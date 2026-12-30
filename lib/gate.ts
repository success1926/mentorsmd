import { prisma } from "@/lib/prisma";
import { needsOnsiteRules, pendingLegal, type PendingDoc } from "@/lib/legal";

// What a student or mentor must do before using MentorsMD (shown as the
// blocking screen in components/AccountGate.tsx, and enforced by the
// message, conversation, checkout and call routes):
//   1. Students: give a date of birth (#104; asked once of students who
//      signed up before it was required).
//   2. Accept new versions of the legal documents (#101, #103).
//   3. Students aged 13-17: wait for a parent or guardian's consent (#107).

export type GateStatus = {
  needsDob: boolean;
  legal: PendingDoc[];
  // "Keep Everything on MentorsMD" still to accept: "new" for an account made
  // in the last day, "changed" for people who joined before the rules. Asked
  // by the website and the app, but not part of `blocked`: phones with an
  // older app have no screen for it, and one person's missing tick shouldn't
  // stop the other person's calls.
  rules: null | "new" | "changed";
  minor: null | {
    status: string; // PENDING, CONSENTED, WITHDRAWN
    parentName: string | null;
    parentEmail: string | null;
    requestStatus: string | null; // the latest request: PENDING, EXPIRED, DECLINED, WITHDRAWN...
    expiresAt: Date | null;
    lastSentAt: Date | null;
  };
  blocked: boolean;
};

export async function accountGate(userId: string): Promise<GateStatus | null> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, role: true, createdAt: true, dateOfBirth: true, minorStatus: true } });
  if (!user) return null;
  if (user.role !== "BUYER" && user.role !== "SELLER") return { needsDob: false, legal: [], rules: null, minor: null, blocked: false };

  const needsDob = user.role === "BUYER" && !user.dateOfBirth;
  const legal = await pendingLegal(user);
  const rules = !(await needsOnsiteRules(user)) ? null : Date.now() - user.createdAt.getTime() < 24 * 3600_000 ? "new" : "changed";
  let minor: GateStatus["minor"] = null;
  if (user.role === "BUYER" && user.minorStatus) {
    const latest = await prisma.parentConsent.findFirst({ where: { userId }, orderBy: { createdAt: "desc" } });
    minor = {
      status: user.minorStatus,
      parentName: latest?.parentName ?? null,
      parentEmail: latest?.parentEmail ?? null,
      requestStatus: latest ? (latest.status === "PENDING" && latest.expiresAt < new Date() ? "EXPIRED" : latest.status) : null,
      expiresAt: latest?.expiresAt ?? null,
      lastSentAt: latest?.lastSentAt ?? null,
    };
  }
  const blocked = needsDob || legal.length > 0 || (!!minor && minor.status !== "CONSENTED");
  return { needsDob, legal, rules, minor, blocked };
}

// For API routes: a short reason this account can't message or book yet, or null.
export async function gateBlockReason(userId: string): Promise<string | null> {
  try {
    const g = await accountGate(userId);
    if (!g || !g.blocked) return null;
    if (g.needsDob) return "Please add your date of birth first (close MentorsMD and open it again to see the form).";
    if (g.legal.length) return `Please review and accept the updated ${g.legal.map((d) => d.label).join(", ")} first (close MentorsMD and open it again to see them).`;
    if (g.minor?.status === "WITHDRAWN") return "Your account is paused because your parent or guardian didn't give, or withdrew, consent.";
    return "Your account is waiting for your parent or guardian's consent. We emailed them a link.";
  } catch (err) {
    // Never lock everyone out because of a database hiccup here.
    console.error("Couldn't check the account gate:", err);
    return null;
  }
}

// When a mentor sends something to a student (message, writing comment,
// hour suggestion, logged hours): a student under 18 whose parent or
// guardian hasn't consented, or withdrew, can't be contacted or billed
// (QC Dec 22). A short reason, or null.
export const MINOR_PAUSED = "Everything with this student is paused until their parent or guardian gives consent. Our team will be in touch about any open package.";
export async function minorPausedFor(studentId: string): Promise<string | null> {
  const s = await prisma.user.findUnique({ where: { id: studentId }, select: { minorStatus: true } });
  return s?.minorStatus && s.minorStatus !== "CONSENTED" ? MINOR_PAUSED : null;
}
// Students whose consent was refused or lost, including while a new request
// is waiting (they asked again, or our team changed the parent). The team can
// settle their packages meanwhile. First-time requests aren't included.
export const CONSENT_GONE_STUDENT = {
  OR: [
    { minorStatus: "WITHDRAWN" },
    { minorStatus: "PENDING", parentConsents: { some: { OR: [{ status: { in: ["DECLINED", "WITHDRAWN"] } }, { consentedAt: { not: null } }] } } },
  ],
};
// The same rule as a database filter: students who aren't paused.
export const NOT_PAUSED_STUDENT = { OR: [{ minorStatus: null }, { minorStatus: "CONSENTED" }] };
// What the paused student is told.
export const STUDENT_PAUSED = "Your account is paused until your parent or guardian gives consent.";

// For calls on a package or intro call: the student must have passed the
// gate (a student under 18 needs a parent or guardian's consent), whoever
// books or joins, and so must the person acting. A short reason, or null.
export async function callGateReason(studentId: string, actorId: string): Promise<string | null> {
  if (actorId === studentId) return gateBlockReason(studentId);
  const own = await gateBlockReason(actorId);
  if (own) return own;
  try {
    const g = await accountGate(studentId);
    if (!g || !g.blocked) return null;
    if (g.minor && g.minor.status !== "CONSENTED") return "Calls with this student are paused until their parent or guardian gives consent.";
    return "This student needs to finish setting up their account before calls can go ahead.";
  } catch (err) {
    console.error("Couldn't check the student's account gate:", err);
    return null;
  }
}
