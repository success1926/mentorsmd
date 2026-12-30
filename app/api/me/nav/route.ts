import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { unreadFor } from "@/lib/unread";
import { isMentorListed, isMentorVisible } from "@/lib/mentor";
import { profileFieldsSelect, profileProgress } from "@/lib/profileCompleteness";
import { CYCLE_RESULTS_ON } from "@/lib/cycleResults";
import { creditBalance } from "@/lib/credit";
import { isStudentProfileFilled, profileFromRow, studentProfileSelect } from "@/lib/studentProfile";
import { getSession, sessionUser } from "@/lib/session";
import { otherSide } from "@/lib/sides";

export const dynamic = "force-dynamic";

// Small status the top bar and the mentor sidebar poll: unread messages,
// and for mentors active packages, profile progress, whether they're live
// on Browse and whether payouts are set up. For students (student area
// v2): active packages, how many wait on their answer, upcoming calls and
// their MentorsMD credit.
export async function GET() {
  const session = await getSession();
  const viewer = sessionUser(session);
  if (!viewer) return NextResponse.json({ unread: 0, unreadConversations: 0, mentor: null, student: null, otherSide: null });
  const userId = viewer.id;
  const role = viewer.role;
  const isMentor = role === "SELLER";

  const [unread, activePackages, me] = await Promise.all([
    unreadFor(userId, role),
    // Active hours packages: paid, not yet approved (working, waiting on the student, or disputed).
    isMentor ? prisma.order.count({ where: { sellerId: userId, kind: { not: null }, status: "IN_ESCROW", approvedAt: null } }) : Promise.resolve(0),
    isMentor
      ? prisma.user.findUnique({
          where: { id: userId },
          select: { ...profileFieldsSelect, id: true, name: true, profileStatus: true, pausedUntil: true, safetyHoldAt: true, profileCompleteAt: true, stripeAccountId: true },
        })
      : Promise.resolve(null),
  ]);

  let mentor = null;
  if (me) {
    const progress = profileProgress(me);
    mentor = {
      id: me.id,
      name: me.name,
      photoUrl: me.photoUrl,
      activePackages,
      progress: { done: progress.done, total: progress.total, complete: progress.complete, missing: progress.sections.filter((s) => !s.done).map((s) => s.label) },
      listed: isMentorListed(me),
      paused: me.profileStatus === "PAUSED" && !isMentorVisible(me),
      removed: me.profileStatus === "REMOVED",
      safetyHold: !!me.safetyHoldAt,
      // Started payout setup (the Payouts page checks with Stripe whether it's finished).
      payoutsStarted: !!me.stripeAccountId,
    };
  }
  const student = role === "BUYER" ? await studentStatus(userId, viewer.name || "") : null;
  return NextResponse.json({ unread: unread.messages, unreadConversations: unread.conversations, mentor, student, otherSide: (session?.user as any)?.appWeb ? null : await otherSideStatus(userId, role) });
}

// The same person's other account (lib/sides.ts), for the Switch button: which
// kind it is and its unread messages. Null for almost everyone.
async function otherSideStatus(userId: string, role: string) {
  if (role !== "BUYER" && role !== "SELLER") return null;
  const other = await otherSide(userId);
  return other ? { role: other.role, unread: (await unreadFor(other.id, other.role)).messages } : null;
}

async function studentStatus(userId: string, name: string) {
  const now = new Date();
  const [me, activePackages, waiting, upcomingCalls, creditCents] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { name: true, photoUrl: true, ...studentProfileSelect } }),
    // Active hours packages: paid, not yet approved (working, waiting on the student, or disputed).
    prisma.order.count({ where: { buyerId: userId, kind: { not: null }, status: "IN_ESCROW", approvedAt: null } }),
    // Marked complete, the 48 hours still running.
    prisma.order.count({ where: { buyerId: userId, kind: { not: null }, status: "IN_ESCROW", approvedAt: null, disputed: false, markedCompleteAt: { not: null }, responseDeadline: { gt: now } } }),
    prisma.callBooking.count({
      where: {
        status: "BOOKED",
        endTime: { gt: now },
        OR: [{ order: { buyerId: userId, status: { in: ["IN_ESCROW", "COMPLETED", "RELEASED"] } } }, { kind: "INTRO", studentId: userId }],
      },
    }),
    creditBalance(userId),
  ]);
  return { name: me?.name || name, photoUrl: me?.photoUrl || null, activePackages, waiting, upcomingCalls, creditCents, cycleResults: CYCLE_RESULTS_ON, profileFilled: me ? isStudentProfileFilled(profileFromRow(me)) : false };
}
