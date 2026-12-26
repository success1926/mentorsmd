import crypto from "crypto";
import { prisma } from "@/lib/prisma";
import { updateLogin } from "@/lib/sides";
import { sendAdminCodeEmail, sendLoginCodeEmail } from "@/lib/email";

// 2-step verification helpers that lib/auth.ts also uses (kept out of
// lib/adminTeam.ts, which imports lib/auth.ts).
//
// Who needs the second step:
//   - Admins: always (authenticator app or email codes).
//   - Mentors: always. A mentor who hasn't picked a method gets email codes,
//     so existing mentors just get a code on their next login.
//   - Students: only if they turned it on in Settings.
//   - Demo logins (DEMO_LOGINS below): never.
// "Trust this device for 30 days" sets a signed cookie, so that browser
// skips the code until it runs out, the password changes, all sessions are
// ended, or the person presses "Forget my trusted devices".
// The codes and one-time tickets live in the AdminMfaToken table (named
// from when only admins had 2-step).

const hash = (t: string) => crypto.createHash("sha256").update(t).digest("hex");

// The fake accounts we test with and give to Apple's and Google's app
// reviewers, who can't read our email. They skip the code. Listed by exact id
// (real ids are random, so no real account can match), never by email or
// signup source. Their mentor profiles are paused and have no payout account.
const DEMO_LOGINS = new Set([
  "demo_student_2026", "demo_student_google", "demo_student_writing", "demo_student_interview", "demo_student_strategy",
  "demo_student_minor", "demo_student_minorwait", "demo_student_new", "demo_both_student", "demo_both_mentor",
  "demo_mentor_2026", "demo_mentor_interview", "demo_mentor_strategy", "demo_mentor_new",
]);

export function needsTwoStep(user: { id: string; role: string; twoFactorMethod: string | null }) {
  if (user.role !== "ADMIN" && DEMO_LOGINS.has(user.id)) return false;
  return user.role === "ADMIN" || user.role === "SELLER" || (user.role === "BUYER" && !!user.twoFactorMethod);
}

// ---- Emailed codes ----
const EMAIL_CODE_MINUTES = 10;
const MAX_CODE_ATTEMPTS = 5;
// A new code at most this often, so refreshing the page doesn't send a pile.
const RESEND_SECONDS = 30;

// Is one of the person's emailed codes still unexpired and unused? The
// code page checks this when it opens (or is reloaded), so a reload
// doesn't send a new code on top of the one already in their inbox.
export async function hasOpenEmailCode(userId: string): Promise<boolean> {
  const row = await prisma.adminMfaToken.findFirst({
    where: { userId, kind: "EMAIL_CODE", usedAt: null, expiresAt: { gt: new Date() }, attempts: { lt: MAX_CODE_ATTEMPTS } },
    select: { id: true },
  });
  return !!row;
}

// Emails a fresh code. Returns false (and sends nothing) when a code went
// out in the last 30 seconds; that one still works. Older codes are not
// cancelled: any unexpired, unused code works, so "Send a new code" never
// breaks the one that arrives late.
export async function sendEmailCode(user: { id: string; email: string; role: string }): Promise<boolean> {
  const recent = await prisma.adminMfaToken.findFirst({
    where: { userId: user.id, kind: "EMAIL_CODE", usedAt: null, createdAt: { gt: new Date(Date.now() - RESEND_SECONDS * 1000) } },
    select: { id: true },
  });
  if (recent) return false;
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
  await prisma.adminMfaToken.create({
    data: { userId: user.id, kind: "EMAIL_CODE", tokenHash: hash(`${user.id}:${code}`), expiresAt: new Date(Date.now() + EMAIL_CODE_MINUTES * 60_000) },
  });
  if (user.role === "ADMIN") await sendAdminCodeEmail(user.email, code);
  else await sendLoginCodeEmail(user.email, code);
  return true;
}

// Is this one of the person's unexpired, unused codes? A wrong guess counts
// against every code that's still open (each allows 5 wrong tries), and
// once one code is used the others are cancelled.
export async function checkEmailCode(userId: string, code: string): Promise<boolean> {
  const clean = String(code || "").replace(/\s/g, "");
  if (!/^\d{6}$/.test(clean)) return false;
  const rows = await prisma.adminMfaToken.findMany({
    where: { userId, kind: "EMAIL_CODE", usedAt: null, expiresAt: { gt: new Date() }, attempts: { lt: MAX_CODE_ATTEMPTS } },
    orderBy: { createdAt: "desc" },
    take: 10,
  });
  if (!rows.length) return false;
  const b = Buffer.from(hash(`${userId}:${clean}`));
  const match = rows.find((row) => {
    const a = Buffer.from(row.tokenHash);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  });
  if (!match) {
    await prisma.adminMfaToken.updateMany({ where: { id: { in: rows.map((r) => r.id) } }, data: { attempts: { increment: 1 } } });
    return false;
  }
  const claim = await prisma.adminMfaToken.updateMany({ where: { id: match.id, usedAt: null }, data: { usedAt: new Date() } });
  if (claim.count !== 1) return false;
  await prisma.adminMfaToken.updateMany({ where: { userId, kind: "EMAIL_CODE", usedAt: null }, data: { usedAt: new Date() } });
  return true;
}

// ---- Session tickets ----
// Once the code is right, the browser gets a one-time ticket and hands it
// to the login session (useSession().update), which marks it verified.
const TICKET_SECONDS = 120;

export async function issueMfaTicket(userId: string): Promise<string> {
  const ticket = crypto.randomBytes(32).toString("hex");
  await prisma.adminMfaToken.create({
    data: { userId, kind: "SESSION", tokenHash: hash(ticket), expiresAt: new Date(Date.now() + TICKET_SECONDS * 1000) },
  });
  return ticket;
}

export async function redeemMfaTicket(userId: string, ticket: unknown): Promise<boolean> {
  if (typeof ticket !== "string" || !/^[a-f0-9]{64}$/.test(ticket)) return false;
  const claim = await prisma.adminMfaToken.updateMany({
    where: { userId, kind: "SESSION", tokenHash: hash(ticket), usedAt: null, expiresAt: { gt: new Date() } },
    data: { usedAt: new Date() },
  });
  return claim.count === 1;
}

// ---- Trusted devices ----
export const TRUST_DAYS = 30;
// One cookie per account, so two people sharing a computer don't mix.
export const trustCookieName = (userId: string) => `mmd_trust_${userId.slice(-10)}`;

function sign(text: string) {
  return crypto.createHmac("sha256", `${process.env.NEXTAUTH_SECRET || ""}:mentorsmd-trusted-device`).update(text).digest("base64url");
}

// The cookie value for "trust this device" (userId.timeMs.signature).
export function trustCookieValue(userId: string, now = Date.now()) {
  return `${userId}.${now}.${sign(`${userId}.${now}`)}`;
}

// Is this cookie a valid "trust this device" for this person? It must be
// signed by us, under 30 days old, and newer than their last password
// change, "end all sessions" and "forget my trusted devices".
export async function isTrustedDevice(userId: string, cookieValue: string | undefined): Promise<boolean> {
  const parts = (cookieValue || "").split(".");
  if (parts.length !== 3 || parts[0] !== userId || !/^\d{10,}$/.test(parts[1])) return false;
  const expected = Buffer.from(sign(`${userId}.${parts[1]}`));
  const given = Buffer.from(parts[2]);
  if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) return false;
  const at = Number(parts[1]);
  if (at + TRUST_DAYS * 86400_000 < Date.now() || at > Date.now() + 60_000) return false;
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { twoFactorTrustAfter: true, passwordChangedAt: true, sessionsRevokedAt: true } });
  if (!u) return false;
  return [u.twoFactorTrustAfter, u.passwordChangedAt, u.sessionsRevokedAt].every((d) => !d || at >= d.getTime());
}

// At login (lib/auth.ts): does this login need the code, and is this
// browser trusted for this person? Reads the cookie from the login request.
export async function twoStepAtLogin(userId: string): Promise<{ needs: boolean; trusted: boolean }> {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, role: true, twoFactorMethod: true, linkedUserId: true } });
  if (!u || !needsTwoStep(u)) return { needs: false, trusted: false };
  // Trusted for either of the person's sides counts for both (lib/sides.ts).
  for (const id of [userId, u.linkedUserId]) {
    if (!id) continue;
    let cookie: string | undefined;
    try {
      const { cookies } = await import("next/headers");
      cookie = (await cookies()).get(trustCookieName(id))?.value;
    } catch {
      cookie = undefined;
    }
    if (await isTrustedDevice(id, cookie)) return { needs: true, trusted: true };
  }
  return { needs: true, trusted: false };
}

// "Forget my trusted devices": every browser needs a code again.
export async function forgetTrustedDevices(userId: string) {
  await updateLogin(userId, { twoFactorTrustAfter: new Date() });
}
