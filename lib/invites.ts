import crypto from "crypto";
import { prisma } from "@/lib/prisma";
import { sendSellerInviteEmail } from "@/lib/email";
import { logAdminAction } from "@/lib/adminLog";
import { siteUrl } from "@/lib/siteUrl";
import { ADULT_AGE, ageOn } from "@/lib/legalKinds";
import { canInviteAgain } from "@/lib/applicationRules";

type InviteCheck = { problem: string; student: boolean } | { problem: null; student: boolean };

// Can this email be invited to mentor? A student can: accepting adds a
// mentor side to the account they have (lib/sides.ts). `student` says so.
// Asked before sending, and again when the invite is accepted.
export async function checkInviteEmail(email: string): Promise<InviteCheck> {
  const rows = await prisma.user.findMany({
    where: { email: { equals: email, mode: "insensitive" } },
    select: { role: true, removedByAdmin: true, safetyHoldAt: true, minorStatus: true, dateOfBirth: true },
  });
  const no = (problem: string) => ({ problem, student: false });
  if (rows.some((r) => r.role === "ADMIN")) return no(`${email} is a team account. Mentors need a different email.`);
  const mentor = rows.find((r) => r.role === "SELLER");
  if (mentor) return no(mentor.removedByAdmin ? `${email} is a mentor who was removed. Restore them in People instead.` : `${email} is already a mentor.`);
  const student = rows.find((r) => r.role === "BUYER");
  if (!student) return { problem: null, student: false };
  if (student.removedByAdmin) return no(`${email} has a student account that was removed. Restore it in People first, then send the invite.`);
  if (student.safetyHoldAt) return no(`${email} has a student account that's paused for review. Unpause it in People first.`);
  if (student.minorStatus || (student.dateOfBirth && ageOn(student.dateOfBirth) < ADULT_AGE)) return no(`${email} has a student account for someone under 18. Mentors must be 18 or over.`);
  return { problem: null, student: true };
}

// Adds `inviteAgain` to each application (see canInviteAgain) and leaves out
// the invite's id.
export async function withInviteAgain<T extends { status: string; inviteId: string | null }>(apps: T[]) {
  const ids = apps.filter((a) => a.status === "INVITED" && a.inviteId).map((a) => a.inviteId!);
  const invites = ids.length ? await prisma.invite.findMany({ where: { id: { in: ids } }, select: { id: true, status: true, expiresAt: true } }) : [];
  const byId = new Map(invites.map((i) => [i.id, i]));
  return apps.map(({ inviteId, ...a }) => ({ ...a, inviteAgain: canInviteAgain(a, inviteId ? byId.get(inviteId) : null) }));
}

// Creates a mentor invite and emails the one-click link. Used by
// Admin -> Invite a mentor and by the one-click Invite on an application.
// `email` must already be normalized (lib/validate.ts normalizeEmail).
export async function createAndSendInvite(email: string, adminId: string) {
  const code = crypto.randomBytes(8).toString("hex").toUpperCase(); // 16 chars - not guessable
  const expiresAt = new Date(Date.now() + 1000 * 60 * 60 * 24 * 7); // 7 days

  const invite = await prisma.invite.create({
    data: { code, email, expiresAt, createdById: adminId },
  });

  await logAdminAction({ adminId, action: "INVITE_SENT", summary: `Invited ${email} to mentor`, targetType: "INVITE", targetId: invite.id });

  const inviteUrl = `${siteUrl()}/become-a-mentor/join?code=${code}&email=${encodeURIComponent(email)}`;

  try {
    await sendSellerInviteEmail(email, inviteUrl);
  } catch (err) {
    console.error("Failed to send invite email:", err);
    // The invite still exists even if the email failed to send - the
    // admin can resend it rather than losing the whole invite over a
    // transient email error. Pass the real reason back so the admin sees
    // it (e.g. "domain is not verified") instead of a silent failure.
    const reason = err instanceof Error ? err.message : String(err);
    // The link goes back to the admin who made the invite (only admins who
    // can create invites reach this), so they can copy and send it themselves.
    return { invite, emailSent: false as const, link: inviteUrl, warning: `Invite created but the email failed to send (${reason}). Copy this link and send it to ${email} yourself:` };
  }
  return { invite, emailSent: true as const };
}
