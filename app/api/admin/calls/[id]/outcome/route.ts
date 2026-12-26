import { NextResponse } from "next/server";
import { readBody } from "@/lib/body";
import { currentAdmin } from "@/lib/adminTeam";
import { prisma } from "@/lib/prisma";
import { logAdminAction } from "@/lib/adminLog";
import { afterOutcome, bookingForOutcome } from "@/lib/callOutcomeRunner";
import { callFits } from "@/lib/hours";
import { COUNTS_AS_HELD, CallOutcome, outcomeLabel } from "@/lib/callOutcomes";

export const dynamic = "force-dynamic";

// Admin -> Calls & recordings: change what happened at a past call.
//   HELD            "Count as held"        (the call is used)
//   FREE_REBOOK     "Give a free rebook"   (the call doesn't count; no emails)
//   STUDENT_NO_SHOW "Mark student no-show" (the call is used; emails both)
//   MENTOR_NO_SHOW  "Mark mentor no-show"  (free rebook; emails both, and a
//                    second one on the order opens the refund dispute)
const ALLOWED: CallOutcome[] = ["HELD", "FREE_REBOOK", "STUDENT_NO_SHOW", "MENTOR_NO_SHOW"];

export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const admin = await currentAdmin("calls");
  if (!admin) return NextResponse.json({ error: "Admin access required" }, { status: 403 });

  const body = await readBody(req);
  const outcome = body?.outcome as CallOutcome;
  if (!ALLOWED.includes(outcome)) return NextResponse.json({ error: "Pick an outcome" }, { status: 400 });

  const booking = await bookingForOutcome(params.id);
  if (!booking) return NextResponse.json({ error: "Call not found" }, { status: 404 });
  // Free intro calls have no order (their outcome is set automatically).
  if (!booking.order) return NextResponse.json({ error: "Intro calls can't be changed here" }, { status: 400 });
  if (booking.status === "CANCELLED") return NextResponse.json({ error: "This call was cancelled" }, { status: 400 });
  if (booking.endTime.getTime() > Date.now()) return NextResponse.json({ error: "This call hasn't ended yet" }, { status: 400 });
  if (booking.outcome === outcome) return NextResponse.json({ ok: true, outcome });
  // A call whose hours were already paid to the mentor can't be made free:
  // the hours would go back in the package and be paid a second time.
  if (!COUNTS_AS_HELD.includes(outcome)) {
    const paid = await prisma.hourEntry.findFirst({ where: { callBookingId: booking.id, voidedAt: null, payoutId: { not: null } }, select: { id: true } });
    if (paid)
      return NextResponse.json(
        { error: "This call was already paid to the mentor, so it can't be made free here. Give the student credit instead (Disputes & Flags)." },
        { status: 400 },
      );
  }

  const orderId = booking.order.id;
  const res = await prisma.$transaction(async (tx) => {
    // Counting a call that was free: its hours must still be there (they may
    // have been used on something else since). Same lock as booking calls and
    // logging work (lib/hourLog.ts).
    if (COUNTS_AS_HELD.includes(outcome) && !COUNTS_AS_HELD.includes(booking.outcome || "")) {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"hours:" + orderId}))`;
      const order = await tx.order.findUnique({
        where: { id: orderId },
        select: {
          kind: true,
          minutesPurchased: true,
          hourEntries: { select: { type: true, minutes: true, voidedAt: true, callBookingId: true } },
          callBookings: { select: { id: true, startTime: true, endTime: true, status: true, outcome: true, kind: true } },
        },
      });
      if (order?.kind && !callFits(order, booking.id)) return null;
    }
    return tx.callBooking.updateMany({
      where: { id: booking.id, outcome: booking.outcome },
      data: { outcome, outcomeAt: new Date(), outcomeById: admin.id },
    });
  });
  if (!res) return NextResponse.json({ error: "This call can't be counted: the package doesn't have enough hours left. The student needs to add hours first." }, { status: 400 });
  if (!res.count) return NextResponse.json({ error: "This call just changed. Refresh the page." }, { status: 409 });

  await logAdminAction({
    adminId: admin.id,
    action: "CALL_OUTCOME",
    summary: `Call on ${booking.startTime.toISOString().slice(0, 10)} for "${booking.order.packageTitle || booking.order.gig.title}" (${booking.order.buyer.name} with ${booking.order.seller.name}): ${outcomeLabel(outcome)}${booking.outcome ? ` (was: ${outcomeLabel(booking.outcome)})` : ""}`,
    targetType: "ORDER",
    targetId: booking.order.id,
    targetUserId: booking.order.sellerId,
    details: { bookingId: booking.id, from: booking.outcome, to: outcome },
  });

  await afterOutcome(booking, outcome);
  return NextResponse.json({ ok: true, outcome });
}
