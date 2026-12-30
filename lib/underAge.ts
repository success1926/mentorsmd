// A student turns out to be under 13 (lib/signupFlow.ts closes the account).
// First stop anything a parent's gift bought for them, however they got to
// the date of birth question (the gift's link, Forgot password or Google):
// the package can't be worked on, approved or paid out to the mentor, its
// future calls are cancelled, and the team is told to refund the parent's
// card in Stripe. Safe to run again. Server only.
import { prisma } from "@/lib/prisma";
import { createFlag } from "@/lib/flags";
import { logAdminAction } from "@/lib/adminLog";
import { reportError } from "@/lib/sentry";
import { money } from "@/lib/format";

export async function stopGiftsForUnder13(userId: string) {
  const gifts = await prisma.gift.findMany({
    where: { studentId: userId, status: { in: ["PAID", "NEEDS_REVIEW"] } },
    select: { id: true, orderId: true, kind: true, packageTitle: true, parentName: true, parentEmail: true, amountCents: true },
  });
  const now = new Date();
  for (const g of gifts) {
    if (g.orderId) {
      await prisma.order.updateMany({
        where: { id: g.orderId, status: { in: ["IN_ESCROW", "COMPLETED"] } },
        data: { status: "REFUNDED", refundedAt: now, markedCompleteAt: null, responseDeadline: null },
      });
      await prisma.callBooking
        .updateMany({ where: { orderId: g.orderId, status: "BOOKED", startTime: { gt: now } }, data: { status: "CANCELLED", cancelledAt: now } })
        .catch((e) => console.error("Couldn't cancel calls on an under-13 gift package:", e));
      await logAdminAction({ adminId: null, action: "GIFT_UNDER_13", summary: `Stopped a gift package (order ${g.orderId}): the student is under 13. Refund the parent in Stripe.`, targetType: "ORDER", targetId: g.orderId });
    }
    await prisma.gift.updateMany({
      where: { id: g.id },
      data: {
        status: "NEEDS_REVIEW",
        reviewNote: `The student is under 13, so their account was closed${g.orderId ? " and the package was stopped (marked refunded, nothing goes to the mentor)" : ""}. Refund the parent's card in Stripe.`,
        claimTokenHash: null,
      },
    });
    // Tells the team (Admin -> Flags, and an email to admins).
    await createFlag({
      kind: "MINOR",
      source: "SYSTEM",
      severity: 3,
      reason: "Gift for a student under 13: refund the parent",
      details: `${g.parentName} (${g.parentEmail}) paid ${money(g.amountCents)} for ${g.kind === "CREDIT" ? "MentorsMD credit" : g.packageTitle || "a package"}. The student entered a date of birth under 13, so the account was closed${g.orderId ? " and the package was marked refunded" : ""}. Refund the parent's card in Stripe (Admin -> Orders & payouts -> Gifts).`,
      orderId: g.orderId ?? null,
      dedupeKey: `gift-under13:${g.id}`,
    });
    await reportError(`[NEEDS MANUAL CHECK] A gift's student is under 13 (gift ${g.id}); refund the parent.`, undefined, { giftId: g.id }, "fatal");
  }
}
