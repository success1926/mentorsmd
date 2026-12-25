// Keeps User.profileCompleteAt in step with the "Finish your profile"
// checklist (lib/profileCompleteness.ts). Call it after anything that can
// change one of the 10 sections: the profile editor, the photo, the hourly
// rate, an admin edit. Server only.
import { prisma } from "@/lib/prisma";
import { isProfileComplete, offersMissing, profileFieldsSelect, publishBlockers } from "@/lib/profileCompleteness";

export async function syncProfileComplete(userId: string) {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { ...profileFieldsSelect, role: true, profileCompleteAt: true, publishedByAdminAt: true } });
  if (!u || u.role !== "SELLER") return false;
  // Mentors who were already listed before the offers rule (Nov 30 2026)
  // stay listed while they add packages; the step shows as to-do for them.
  // Published by an admin: listed as long as the essentials are there.
  const complete =
    isProfileComplete(u) ||
    (!!u.profileCompleteAt && isProfileComplete({ ...u, gigs: undefined })) ||
    (!!u.publishedByAdminAt && publishBlockers(u).length === 0);
  if (complete && !u.profileCompleteAt) {
    await prisma.user.update({ where: { id: userId }, data: { profileCompleteAt: new Date() } });
  } else if (!complete && u.profileCompleteAt) {
    await prisma.user.update({ where: { id: userId }, data: { profileCompleteAt: null } });
  }
  return complete;
}

// The offers rule (single hours on + an hour pack + a bigger package):
// would switching this offer off break it? Mentors who already meet the
// rule must add a replacement first. Returns the message to show, or "".
export async function offersRuleBlocks(mentorId: string, gigId: string) {
  const gigs = await prisma.gig.findMany({ where: { sellerId: mentorId, kind: { in: ["HOURLY", "BUNDLE", "SPECIALIZED"] } }, select: { id: true, kind: true, active: true } });
  if (offersMissing(gigs)) return ""; // not meeting it yet: nothing to protect
  const after = gigs.map((g) => (g.id === gigId ? { ...g, active: false } : g));
  if (!offersMissing(after)) return "";
  const g = gigs.find((x) => x.id === gigId);
  return g?.kind === "HOURLY"
    ? "Every mentor offers single hours, so this stays on."
    : `Every mentor needs single hours plus at least one hour pack and one bigger package. Add another ${g?.kind === "BUNDLE" ? "hour pack" : "package"} before removing this one.`;
}
