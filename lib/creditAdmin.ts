// MentorsMD credit given by admins (redesign Oct 2026, docs/redesign-2026-10.md
// section 6): "Refund as credit" when settling a dispute, and manual
// adjustments in Admin -> People. The ledger itself is lib/credit.ts.
// Server only.
//
// Refund as credit (hours packages with an open dispute):
//   - Any amount from $0.01 up to everything the student paid for the
//     package: its price plus paid "Add hours" top-ups, including the part
//     they paid with credit.
//   - The student gets a CreditEntry (reason DISPUTE_REFUND, the admin, the
//     package) and the "MentorsMD credit added" email.
//   - The package closes: a full refund marks it Refunded (nothing more is
//     paid to the mentor); a partial refund approves it, and the refund is
//     taken off the mentor's final payout for it (lib/payoutRules.ts:
//     unpaid + unused hours at the package rate, minus the refund, never
//     below zero). Calls still booked on it are cancelled.
//   - Also allowed without a dispute on an active package of a student
//     under 18 whose parent or guardian said no or withdrew consent.
import { prisma } from "@/lib/prisma";
import { creditBalance, lockCredit } from "@/lib/credit";
import { logAdminAction } from "@/lib/adminLog";
import { closeDisputeFlag } from "@/lib/flags";
import { sendCreditIssuedEmail } from "@/lib/email";
import { cancelFutureCalls } from "@/lib/callBooking";
import { money } from "@/lib/options";
import { CONSENT_GONE_STUDENT } from "@/lib/gate";

export class CreditError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

export const CREDIT_ADJUST_MAX_CENTS = 1_000_000; // $10,000 per adjustment

// The most that can be refunded as credit on a package.
export function refundableCents(o: { amount: number; topUps: { amountCents: number }[]; creditEntries: { amountCents: number }[] }) {
  const paid = o.amount + o.topUps.reduce((s, t) => s + t.amountCents, 0);
  const already = o.creditEntries.reduce((s, c) => s + c.amountCents, 0);
  return Math.max(0, paid - already);
}

export async function refundAsCredit(orderId: string, admin: { id: string; name: string }, amountCents: unknown, note: string) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: {
      gig: { select: { title: true } },
      buyer: { select: { id: true, name: true, email: true } },
      seller: { select: { name: true } },
      topUps: { where: { status: "PAID" }, select: { amountCents: true } },
      creditEntries: { where: { reason: "DISPUTE_REFUND" }, select: { amountCents: true } },
    },
  });
  if (!order || !order.kind) throw new CreditError("Package not found", 404);
  const disputeOpen = order.disputed && !order.disputeResolvedAt;
  const consentGone = !order.disputed && (await prisma.user.count({ where: { id: order.buyerId, ...CONSENT_GONE_STUDENT } })) > 0;
  if (order.status !== "IN_ESCROW" || (!disputeOpen && !consentGone)) {
    throw new CreditError("Refund as credit is for active packages with an open dispute, or where a parent or guardian withdrew consent.");
  }
  const max = refundableCents(order);
  if (typeof amountCents !== "number" || !Number.isInteger(amountCents) || amountCents < 1) throw new CreditError("Enter the amount to refund as credit.");
  if (amountCents > max) throw new CreditError(`At most ${money(max)} can be refunded on this package (what the student paid).`);
  const full = amountCents === max;
  const now = new Date();
  const title = order.packageTitle || order.gig.title;

  await prisma.$transaction(async (tx) => {
    await lockCredit(tx, order.buyerId);
    const claim = await tx.order.updateMany({
      // minutesPurchased: hours added meanwhile change what can be refunded.
      where: disputeOpen
        ? { id: order.id, minutesPurchased: order.minutesPurchased, status: "IN_ESCROW", disputed: true, disputeResolvedAt: null }
        : { id: order.id, minutesPurchased: order.minutesPurchased, status: "IN_ESCROW", disputed: false, buyer: CONSENT_GONE_STUDENT },
      data: full
        ? { status: "REFUNDED", refundedAt: now, disputeResolvedAt: now, disputeResolution: "CREDIT", markedCompleteAt: null, responseDeadline: null }
        : { status: "COMPLETED", approvedAt: now, completedAt: now, autoApproved: false, responseDeadline: null, disputeResolvedAt: now, disputeResolution: "CREDIT" },
    });
    if (!claim.count) throw new CreditError("This package just changed. Refresh the page.", 409);
    await tx.creditEntry.create({
      data: { userId: order.buyerId, amountCents, reason: "DISPUTE_REFUND", note: note.trim().slice(0, 500) || (disputeOpen ? "Refunded as credit to settle a dispute" : "Refunded as credit after consent was withdrawn"), orderId: order.id, adminId: admin.id },
    });
  });

  // A closed package keeps no future calls (cancelled the normal way, so
  // both people are told and the time is free again).
  await cancelFutureCalls(order.id, { id: admin.id, name: "The MentorsMD team" });

  await logAdminAction({
    adminId: admin.id,
    action: "ORDER_CREDIT_REFUND",
    summary: `Refunded ${money(amountCents)} as MentorsMD credit on ${title} (${full ? "full refund" : `partial; the rest is paid to ${order.seller.name}`}) ${disputeOpen ? "to settle a dispute" : "because a parent or guardian withdrew consent"}`,
    targetType: "ORDER",
    targetId: order.id,
    targetUserId: order.sellerId,
    details: { amountCents, full, note: note || undefined },
  });
  // Not the mentor's fault when consent was withdrawn: only a dispute's flag
  // is closed as upheld (that counts toward pausing a mentor).
  if (disputeOpen) await closeDisputeFlag(order.id, "REFUND", admin.id);
  const balance = await creditBalance(order.buyerId);
  await sendCreditIssuedEmail(order.buyer.email, {
    name: order.buyer.name,
    amount: money(amountCents),
    packageTitle: title,
    note: note.trim() || (disputeOpen ? "Refunded as credit to settle your dispute." : "Refunded as credit by the MentorsMD team."),
    balance: money(balance),
  }).catch((err) => console.error("Credit email failed", err));
  return { full, amountCents, balanceCents: balance };
}

// Admin -> People -> a student: add (+) or remove (-) credit, with a reason.
export async function adjustCredit(userId: string, admin: { id: string }, amountCents: unknown, reason: string) {
  if (typeof amountCents !== "number" || !Number.isInteger(amountCents) || amountCents === 0) throw new CreditError("Enter an amount to add or remove.");
  if (Math.abs(amountCents) > CREDIT_ADJUST_MAX_CENTS) throw new CreditError(`At most ${money(CREDIT_ADJUST_MAX_CENTS)} at a time.`);
  const why = reason.trim();
  if (!why) throw new CreditError("Say why (the reason is saved in the action log).");
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, name: true, email: true, role: true } });
  if (!user || user.role !== "BUYER") throw new CreditError("Credit is for student accounts.", 404);

  const balance = await prisma.$transaction(async (tx) => {
    await lockCredit(tx, userId);
    const before = await creditBalance(userId, tx);
    if (before + amountCents < 0) throw new CreditError(`Their balance is ${money(before)}, so at most that can be removed.`);
    await tx.creditEntry.create({ data: { userId, amountCents, reason: "ADMIN_ADJUST", note: why.slice(0, 500), adminId: admin.id } });
    return before + amountCents;
  });
  await logAdminAction({
    adminId: admin.id,
    action: "CREDIT_ADJUST",
    summary: `${amountCents > 0 ? "Added" : "Removed"} ${money(Math.abs(amountCents))} of MentorsMD credit ${amountCents > 0 ? "to" : "from"} ${user.name}: ${why}`.slice(0, 500),
    targetType: "USER",
    targetId: user.id,
    targetUserId: user.id,
    details: { amountCents, reason: why, balanceAfterCents: balance },
  });
  if (amountCents > 0) {
    // The reason is for the team (action log), so it isn't put in the email.
    await sendCreditIssuedEmail(user.email, { name: user.name, amount: money(amountCents), balance: money(balance) }).catch((err) => console.error("Credit email failed", err));
  }
  return { balanceCents: balance };
}
