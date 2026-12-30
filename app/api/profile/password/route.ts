import { NextResponse } from "next/server";
import { readBody } from "@/lib/body";
import bcrypt from "bcrypt";
import { prisma } from "@/lib/prisma";
import { updateLogin } from "@/lib/sides";
import { isValidNewPassword, PASSWORD_RULE } from "@/lib/validate";
import { RATE_LIMITS, rateLimit, tooMany } from "@/lib/rateLimit";
import { requireUser } from "@/lib/session";

// Change password while logged in. Requires the current password, so
// someone who walks up to an unlocked laptop can't lock the owner out.
export async function POST(req: Request) {
  const me = await requireUser();
  if (me instanceof NextResponse) return me;
  const userId = me.id;

  const { currentPassword, newPassword } = await readBody(req);
  if (!isValidNewPassword(newPassword)) return NextResponse.json({ error: PASSWORD_RULE }, { status: 400 });

  const user = await prisma.user.findUnique({ where: { id: userId }, select: { passwordHash: true } });
  if (!user?.passwordHash) {
    return NextResponse.json({ error: "This account signs in with Google, so it doesn't have a password here." }, { status: 400 });
  }
  const tries = await rateLimit(RATE_LIMITS.passwordChange, userId);
  if (!tries.ok) return tooMany(tries.retryAfterSec, "Too many tries. Please wait a few minutes, or use Forgot Password.");
  if (typeof currentPassword !== "string" || !(await bcrypt.compare(currentPassword, user.passwordHash))) {
    return NextResponse.json({ error: "Your current password isn't right" }, { status: 400 });
  }

  await updateLogin(userId, {
    // passwordChangedAt ends every other logged-in session (within a few
    // minutes); the browser that made the change signs in again right away.
    passwordHash: await bcrypt.hash(newPassword, 12), failedLoginAttempts: 0, lockedUntil: null, passwordChangedAt: new Date(),
  });
  return NextResponse.json({ success: true });
}
