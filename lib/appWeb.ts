import crypto from "crypto";
import { decode, encode, type JWT } from "next-auth/jwt";
import { appSessionActive } from "@/lib/appAuth";
import { needsTwoStep } from "@/lib/mfa";
import { prisma } from "@/lib/prisma";
import { APP_WEB_MAX_MS } from "@/lib/sessionRules";
import { siteUrl } from "@/lib/siteUrl";

// Opening a website page from the phone app without signing in again.
//
//   1. The app (signed in, Bearer token) asks POST /api/app/web-link for a
//      pass to one page. The pass is sealed, works once, and runs out in 60
//      seconds. Only its hash is stored (AdminMfaToken, kind "APP_WEB").
//   2. The app opens GET /api/app/web-session in a private web view inside
//      the app (its cookies are gone when it's closed) and sends the pass in
//      a request header.
//   3. That route uses up the pass, sets a login cookie tied to the app's
//      session, and goes to the page.
//
// Why a header and not a link: nothing secret is ever in an address, so it
// can't end up in history, logs, link previews or a forwarded message, and a
// link scanner can't use it. Another website can't send the header either
// (the browser would ask us first, and we don't allow it), so nobody can be
// tricked into being signed in as someone else.
//
// The login cookie it makes (token.appWeb, checked in lib/auth.ts):
//   - ends at once when the phone is signed out, the password changes, all
//     sessions are ended, or the account is removed or deleted,
//   - lasts 12 hours at most,
//   - can't change 2-step verification (lib/twoStep.ts).
// Admins never get one.

export const WEB_PASS_HEADER = "x-mentorsmd-app-pass";
const PASS_SECONDS = 60;
const PASS_SALT = "mentorsmd-app-web-pass";
const KIND = "APP_WEB";
const hash = (t: string) => crypto.createHash("sha256").update(t).digest("hex");

function secret() {
  const s = process.env.NEXTAUTH_SECRET;
  if (!s) throw new Error("NEXTAUTH_SECRET is not set");
  return s;
}

// The pages the app may open signed in. Not Settings (password, 2-step,
// delete account: those ask for a real sign-in) and nothing for admins.
const PAGES = ["/dashboard", "/orders", "/messages", "/calendar", "/credit", "/receipts", "/about-you"];
const NOT_PAGES = ["/dashboard/settings"];
const under = (p: string, list: string[]) => list.some((x) => p === x || p.startsWith(x + "/"));

// A page on this site the app may open, tidied ("/receipts/abc#x"), or null.
export function cleanWebPath(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 300 || !/^\/[a-zA-Z0-9]/.test(value)) return null;
  if (/[\\\s\u0000-\u001f\u007f]/.test(value) || /%(2f|5c|2e|00)/i.test(value)) return null;
  let u: URL;
  try {
    u = new URL(value, "https://site.invalid");
  } catch {
    return null;
  }
  if (u.origin !== "https://site.invalid" || u.pathname.includes("//")) return null;
  if (!under(u.pathname, PAGES) || under(u.pathname, NOT_PAGES)) return null;
  return u.pathname + u.search + u.hash;
}

type Ready = { user: { id: string; name: string; email: string; role: string }; startedAt: Date };

// Is this phone session still good, and has it done every sign-in step the
// account asks for today?
async function readySession(appSid: string, userId: string): Promise<Ready | null> {
  const row = await prisma.appSession.findUnique({
    where: { id: appSid },
    include: {
      user: {
        select: {
          id: true, name: true, email: true, role: true, removedByAdmin: true, adminDisabledAt: true, deletedAt: true,
          passwordChangedAt: true, sessionsRevokedAt: true, twoFactorMethod: true, twoFactorEnabledAt: true,
        },
      },
    },
  });
  if (!row || row.userId !== userId || !appSessionActive(row)) return null;
  const u = row.user;
  if (u.deletedAt || (u.role !== "BUYER" && u.role !== "SELLER")) return null;
  // 2-step turned on (or switched) after this phone signed in: the phone
  // hasn't entered a code under it, so the website must ask.
  if (needsTwoStep(u) && u.twoFactorEnabledAt && u.twoFactorEnabledAt > row.createdAt) return null;
  return { user: { id: u.id, name: u.name, email: u.email, role: u.role }, startedAt: row.createdAt };
}

export async function issueWebPass(appSid: string, userId: string, path: string): Promise<string | null> {
  if (!(await readySession(appSid, userId))) return null;
  const n = crypto.randomBytes(32).toString("base64url");
  // Old passes are tidied as new ones are made.
  await prisma.adminMfaToken.deleteMany({ where: { userId, kind: KIND, expiresAt: { lt: new Date() } } });
  await prisma.adminMfaToken.create({ data: { userId, kind: KIND, tokenHash: hash(n), expiresAt: new Date(Date.now() + PASS_SECONDS * 1000) } });
  return encode({ token: { sub: userId, appSid, path, n, purpose: KIND }, secret: secret(), salt: PASS_SALT, maxAge: PASS_SECONDS });
}

// Uses up a pass: who it's for and where to go, or null.
export async function redeemWebPass(raw: unknown): Promise<{ user: Ready["user"]; appSid: string; path: string } | null> {
  if (typeof raw !== "string" || !raw || raw.length > 2500) return null;
  let t: JWT | null = null;
  try {
    t = await decode({ token: raw, secret: secret(), salt: PASS_SALT });
  } catch {
    return null;
  }
  if (!t?.sub || t.purpose !== KIND || typeof t.appSid !== "string" || typeof t.n !== "string") return null;
  const path = cleanWebPath(t.path);
  if (!path) return null;
  const claim = await prisma.adminMfaToken.updateMany({
    where: { userId: t.sub, kind: KIND, tokenHash: hash(t.n), usedAt: null, expiresAt: { gt: new Date() } },
    data: { usedAt: new Date() },
  });
  if (claim.count !== 1) return null;
  const ready = await readySession(t.appSid, t.sub);
  return ready ? { user: ready.user, appSid: t.appSid, path } : null;
}

// Same rule as next-auth (secure cookies on https).
const secureCookies = () => siteUrl().startsWith("https://") || !!process.env.VERCEL;

// The website login cookie for a redeemed pass.
export async function webSessionCookie(user: Ready["user"], appSid: string) {
  const now = Date.now();
  const token: JWT = {
    sub: user.id, name: user.name, email: user.email, role: user.role,
    issuedAtMs: now, lastSeenMs: now, roleCheckedAt: now, needs2fa: false, mfa: true,
    appWeb: true, appSid, appWebUntilMs: now + APP_WEB_MAX_MS,
  };
  const secure = secureCookies();
  return {
    name: `${secure ? "__Secure-" : ""}next-auth.session-token`,
    value: await encode({ token, secret: secret(), maxAge: APP_WEB_MAX_MS / 1000 }),
    options: { httpOnly: true, sameSite: "lax" as const, path: "/", secure },
  };
}
