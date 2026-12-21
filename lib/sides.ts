import { Prisma, type Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";

// One login, two sides (Dec 2026).
//
// The same person can be a student AND a mentor under one email. Each side
// is its own account row (its own messages, orders, calendar, profile and
// money), so everything else on the site keeps treating an account as a
// student or a mentor. The two rows point at each other with linkedUserId.
//
//   - The mentor side only ever comes from an accepted invite
//     (app/api/signup/seller). The student side can be added by any mentor
//     in Settings (app/api/me/sides), like signing up.
//   - Sign-in details are the same on both rows: password, failed-login
//     lock, 2-step settings. ALWAYS write those with updateLogin().
//   - Google is linked to one of the rows and opens either side.
//   - Switching changes who the login session is for (lib/auth.ts on the
//     website, app/api/app/auth/switch in the phone app).

type Db = Prisma.TransactionClient | typeof prisma;
export type SideRole = "BUYER" | "SELLER";
export const isSideRole = (role: unknown): role is SideRole => role === "BUYER" || role === "SELLER";

// This account and, if there is one, the same person's other side.
export const bothSides = (userId: string) => ({ OR: [{ id: userId }, { linkedUserId: userId }] });

type LoginData = Pick<
  Prisma.UserUpdateManyMutationInput,
  | "passwordHash" | "passwordChangedAt" | "failedLoginAttempts" | "lockedUntil"
  | "twoFactorMethod" | "totpSecret" | "totpLastStep" | "twoFactorEnabledAt" | "twoFactorTrustAfter"
>;

// Changes a sign-in detail on both sides at once.
export function updateLogin(userId: string, data: LoginData, db: Db = prisma) {
  return db.user.updateMany({ where: bothSides(userId), data });
}

// One key for the person's wrong-password limit, whichever side it is.
export const loginKey = (u: { id: string; linkedUserId: string | null }) => (u.linkedUserId && u.linkedUserId < u.id ? u.linkedUserId : u.id);

type Usable = { removedByAdmin: boolean; adminDisabledAt: Date | null; deletedAt: Date | null };
export const canSignIn = (u: Usable) => !u.removedByAdmin && !u.adminDisabledAt && !u.deletedAt;

// Which side a login opens: the one they used last.
export function sideToOpen<T extends Usable & { lastActiveAt: Date | null }>(rows: T[]): T | null {
  return rows.filter(canSignIn).sort((a, b) => (b.lastActiveAt?.getTime() ?? 0) - (a.lastActiveAt?.getTime() ?? 0))[0] ?? null;
}

const SIDE = {
  id: true, name: true, email: true, role: true, linkedUserId: true, removedByAdmin: true, adminDisabledAt: true, deletedAt: true,
  profileStatus: true, twoFactorMethod: true, twoFactorEnabledAt: true,
} as const;

// The person's other side, if they have one they can open.
export async function otherSide(userId: string) {
  const other = await prisma.user.findUnique({ where: { linkedUserId: userId }, select: SIDE });
  return other && isSideRole(other.role) && canSignIn(other) ? other : null;
}

// Are these two accounts the same person? (Nobody books, pays or messages themselves.)
export async function samePerson(a: string, b: string): Promise<boolean> {
  return a === b || (await prisma.user.count({ where: { id: a, linkedUserId: b } })) > 0;
}
export const OWN_PROFILE = "This is your own mentor profile, so you can't message, book or buy from it.";

// Adds the missing side to an account, with the same sign-in details. Run
// inside a transaction. Throws P2002 if a side was just added by another request.
export async function addSide(tx: Prisma.TransactionClient, fromId: string, role: SideRole, data: Omit<Prisma.UserUncheckedCreateInput, "email" | "role" | "linkedUserId">) {
  // Mentors always use 2-step, so a person with a mentor side has it on both.
  await tx.user.updateMany({ where: { id: fromId, twoFactorMethod: null }, data: { twoFactorMethod: "EMAIL", twoFactorEnabledAt: new Date() } });
  const from = await tx.user.findUniqueOrThrow({ where: { id: fromId } });
  if (from.linkedUserId || !isSideRole(from.role) || from.role === role) throw new Error("ALREADY_LINKED");
  const created = await tx.user.create({
    data: {
      ...data,
      email: from.email,
      role: role as Role,
      linkedUserId: from.id,
      passwordHash: from.passwordHash, passwordChangedAt: from.passwordChangedAt,
      failedLoginAttempts: from.failedLoginAttempts, lockedUntil: from.lockedUntil,
      twoFactorMethod: from.twoFactorMethod, totpSecret: from.totpSecret, totpLastStep: from.totpLastStep,
      twoFactorEnabledAt: from.twoFactorEnabledAt, twoFactorTrustAfter: from.twoFactorTrustAfter,
    },
  });
  await tx.user.update({ where: { id: from.id }, data: { linkedUserId: created.id } });
  return created;
}
