// Card chargebacks and refunds made in Stripe (Stripe webhook events
// charge.dispute.created, charge.dispute.closed and charge.refunded).
// Server only.
//
// A student (or a parent who paid for a gift) can ask their bank to take a
// payment back. When that happens:
//   - the package it paid for is put on hold like a dispute (Order.disputed),
//     so its hours aren't paid to the mentor and no calls or hours can be
//     added until the team decides; it shows in Admin -> Disputes;
//   - a high-severity flag is raised, which emails the team (Admin -> Flags).
//   - a gift of MentorsMD credit: what the student hasn't spent yet is frozen
//     (a CHARGEBACK_HOLD entry taking it off their balance).
// If MentorsMD wins the chargeback, the hold is lifted (only if it was the
// chargeback that put it there) and frozen credit is given back. If it's lost,
// the hold stays for the team and the credit stays off the balance.
// A refund made by hand in Stripe is only flagged.
import Stripe from "stripe";
import { prisma } from "@/lib/prisma";
import { stripe } from "@/lib/stripe";
import { createFlag } from "@/lib/flags";
import { money } from "@/lib/format";
import { creditBalance, lockCredit } from "@/lib/credit";
import { settleFromStripe, settleGiftsFromStripe } from "@/lib/owedRefunds";
import { closeOpenCheckouts } from "@/lib/hourCheckout";
import { RESPONSE_WINDOW_HOURS } from "@/lib/finishing";

// Marks the dispute reason of a hold placed by a chargeback.
export const CHARGEBACK_REASON_PREFIX = "Card chargeback";

type Purchase = { creditGiftCents?: number; orderId: string | null; what: string; studentId: string | null; mentorId: string | null };

const idOf = (x: string | { id: string } | null | undefined) => (typeof x === "string" ? x : x?.id ?? null);

// What a payment (PaymentIntent id) paid for: an order, "Add hours" on an
// order, or a gift. App payments store the "pi_" id; website payments
// store the Checkout Session ("cs_") id, found from the PaymentIntent.
async function purchaseFor(paymentIntentId: string): Promise<Purchase | null> {
  const fromIds = async (ids: string[]): Promise<Purchase | null> => {
    const order = await prisma.order.findFirst({ where: { stripePaymentIntentId: { in: ids } }, select: { id: true, buyerId: true, sellerId: true } });
    if (order) return { orderId: order.id, what: `order ${order.id}`, studentId: order.buyerId, mentorId: order.sellerId };
    const topUp = await prisma.hourTopUp.findFirst({
      where: { OR: [{ stripePaymentIntentId: { in: ids } }, { stripeSessionId: { in: ids } }] },
      select: { id: true, order: { select: { id: true, buyerId: true, sellerId: true } } },
    });
    if (topUp) return { orderId: topUp.order.id, what: `added hours ${topUp.id} on order ${topUp.order.id}`, studentId: topUp.order.buyerId, mentorId: topUp.order.sellerId };
    const gift = await prisma.gift.findFirst({
      where: { OR: [{ stripePaymentIntentId: { in: ids } }, { stripeSessionId: { in: ids } }] },
      select: { id: true, orderId: true, studentId: true, mentorId: true, amountCents: true, creditEntryId: true },
    });
    if (gift) return { creditGiftCents: gift.creditEntryId ? gift.amountCents : undefined, orderId: gift.orderId, what: `gift ${gift.id}${gift.orderId ? ` (order ${gift.orderId})` : " (MentorsMD credit)"}`, studentId: gift.studentId, mentorId: gift.mentorId };
    return null;
  };
  const direct = await fromIds([paymentIntentId]);
  if (direct) return direct;
  const refs = await paymentRefs(paymentIntentId);
  return refs.length > 1 ? fromIds(refs) : null;
}

// The payment's own id, plus its checkout page's id if it was paid on one.
async function paymentRefs(paymentIntentId: string) {
  try {
    const sessions = await stripe.checkout.sessions.list({ payment_intent: paymentIntentId, limit: 1 });
    if (sessions.data[0]) return [paymentIntentId, sessions.data[0].id];
  } catch (err) {
    console.error("Couldn't look up the checkout page for a payment", paymentIntentId, err);
  }
  return [paymentIntentId];
}

const holdNote = (disputeId: string) => `Stripe dispute ${disputeId}`;

// Takes the unspent part of a disputed credit gift off the student's balance,
// once per dispute. Returns how much was frozen.
async function freezeGiftCredit(dispute: Stripe.Dispute, studentId: string, giftCents: number) {
  return prisma.$transaction(async (tx) => {
    await lockCredit(tx, studentId);
    const note = holdNote(dispute.id);
    const before = await tx.creditEntry.findFirst({ where: { userId: studentId, reason: "CHARGEBACK_HOLD", note }, select: { amountCents: true } });
    if (before) return -before.amountCents;
    const amount = Math.min(giftCents, dispute.amount, await creditBalance(studentId, tx));
    if (amount > 0) await tx.creditEntry.create({ data: { userId: studentId, amountCents: -amount, reason: "CHARGEBACK_HOLD", note } });
    return Math.max(0, amount);
  });
}

// Won: the frozen credit goes back, once.
async function unfreezeGiftCredit(disputeId: string, studentId: string) {
  await prisma.$transaction(async (tx) => {
    await lockCredit(tx, studentId);
    const rows = await tx.creditEntry.findMany({ where: { userId: studentId, reason: { in: ["CHARGEBACK_HOLD", "CHARGEBACK_RELEASED"] }, note: holdNote(disputeId) }, select: { amountCents: true } });
    const frozen = -rows.reduce((s, r) => s + r.amountCents, 0);
    if (frozen > 0) await tx.creditEntry.create({ data: { userId: studentId, amountCents: frozen, reason: "CHARGEBACK_RELEASED", note: holdNote(disputeId) } });
  });
}

// charge.dispute.created
export async function chargebackOpened(sent: Stripe.Dispute) {
  // Stripe can send this twice, or after the "closed" one: use the dispute as it is now, and don't hold a settled one again.
  const dispute = await stripe.disputes.retrieve(sent.id).catch((err) => { console.error("Couldn't look up a dispute", sent.id, err); return sent; });
  if (["won", "warning_closed"].includes(dispute.status)) return;
  // Lost before this event got through (Stripe tries again when it fails): the
  // money is gone, so the package is still held and unspent credit still
  // frozen, unless that was already done once and the team has it.
  const lost = dispute.status === "lost";
  if (lost && (await prisma.flag.count({ where: { dedupeKey: `chargeback:${dispute.id}` } }))) return;
  const pi = idOf(dispute.payment_intent as any);
  const purchase = pi ? await purchaseFor(pi) : null;
  let held = false;
  if (purchase?.orderId) {
    // Only a package still waiting to be paid out, and not already under an
    // open dispute (that one stays as it is). An earlier dispute that was
    // settled doesn't count: disputed stays true after it's resolved.
    const r = await prisma.order.updateMany({
      where: { id: purchase.orderId, status: { in: ["IN_ESCROW", "COMPLETED"] }, OR: [{ disputed: false }, { disputeResolvedAt: { not: null } }] },
      data: { disputed: true, disputeReason: `${CHARGEBACK_REASON_PREFIX} (${dispute.reason || "no reason given"}), Stripe dispute ${dispute.id}`, disputeResolvedAt: null, disputeResolution: null },
    });
    held = r.count > 0;
    // Already held by another chargeback (the package and its added hours are
    // separate payments): this one is noted too, so winning one of them
    // doesn't lift the hold while the other is open.
    if (!held) {
      const other = await prisma.order.findFirst({
        where: { id: purchase.orderId, disputed: true, disputeResolvedAt: null, disputeReason: { startsWith: CHARGEBACK_REASON_PREFIX } },
        select: { disputeReason: true },
      });
      if (other?.disputeReason) {
        held = true;
        if (!other.disputeReason.includes(holdNote(dispute.id))) {
          await prisma.order.updateMany({ where: { id: purchase.orderId, disputeReason: other.disputeReason }, data: { disputeReason: `${other.disputeReason}, ${holdNote(dispute.id)}` } });
        }
      }
    }
  }
  let creditText = "";
  if (purchase?.creditGiftCents && purchase.studentId) {
    // Credit sitting in an unpaid checkout comes back first, so it's frozen too.
    const [orders, topUps] = await Promise.all([
      prisma.order.count({ where: { buyerId: purchase.studentId, status: "PENDING_PAYMENT", creditAppliedCents: { gt: 0 } } }),
      prisma.hourTopUp.count({ where: { buyerId: purchase.studentId, status: "PENDING", creditAppliedCents: { gt: 0 } } }),
    ]);
    if (orders || topUps) {
      await closeOpenCheckouts(purchase.studentId, "Gift credit was frozen").catch((err) => console.error("Couldn't close checkouts before freezing credit", err));
    }
    const frozen = await freezeGiftCredit(dispute, purchase.studentId, purchase.creditGiftCents);
    const spent = Math.min(purchase.creditGiftCents, dispute.amount) - frozen;
    creditText = `${money(frozen)} of the credit was unspent and is now frozen.${spent > 0 ? ` The student had already used ${money(spent)}.` : ""} `;
  }
  await createFlag({
    kind: "DISPUTE",
    source: "SYSTEM",
    severity: 3,
    reason: `Card chargeback: ${money(dispute.amount)}`,
    details:
      `The card holder asked their bank to take back ${money(dispute.amount)} (reason: ${dispute.reason || "none given"}). ` +
      (purchase ? `It paid for ${purchase.what}. ` : `We couldn't match it to a purchase (payment ${pi || "unknown"}). `) +
      (held ? "The package is on hold (no payout to the mentor) until you decide in Disputes. " : purchase?.orderId ? "The package was already paid out, refunded or under a dispute, so nothing was put on hold. " : "") +
      creditText +
      (lost ? `The bank already decided for the card holder (Stripe dispute ${dispute.id}).` : `Respond to it in Stripe (Payments -> Disputes, ${dispute.id}) before the deadline.`),
    reporterId: purchase?.studentId ?? null,
    orderId: purchase?.orderId ?? null,
    dedupeKey: `chargeback:${dispute.id}`,
    dedupeDays: 365,
  });
}

// charge.dispute.closed
export async function chargebackClosed(dispute: Stripe.Dispute) {
  const pi = idOf(dispute.payment_intent as any);
  const purchase = pi ? await purchaseFor(pi) : null;
  const won = dispute.status === "won" || dispute.status === "warning_closed";
  if (won && purchase?.creditGiftCents && purchase.studentId) await unfreezeGiftCredit(dispute.id, purchase.studentId);
  if (won && purchase?.orderId) {
    // Another chargeback is still holding it: only this one comes off the note.
    const order = await prisma.order.findUnique({ where: { id: purchase.orderId }, select: { disputed: true, disputeResolvedAt: true, disputeReason: true } });
    const rest = order?.disputed && !order.disputeResolvedAt && order.disputeReason?.startsWith(CHARGEBACK_REASON_PREFIX) && order.disputeReason.includes(holdNote(dispute.id))
      ? order.disputeReason.replace(`, ${holdNote(dispute.id)}`, "")
      : null;
    if (rest?.includes(holdNote(""))) {
      await prisma.order.updateMany({ where: { id: purchase.orderId, disputeReason: order!.disputeReason }, data: { disputeReason: rest } });
    }
    // Lift only the hold this chargeback placed.
    const hold = { id: purchase.orderId, disputed: true, disputeResolvedAt: null, disputeReason: { contains: `Stripe dispute ${dispute.id}` } };
    const now = new Date();
    // The student couldn't answer during the hold, so a package waiting on
    // them gets a fresh 48 hours. In one transaction with lifting it, so the
    // auto-approval cron can't slip in between.
    await prisma.$transaction([
      prisma.order.updateMany({
        where: { ...hold, status: "IN_ESCROW", approvedAt: null, markedCompleteAt: { not: null }, responseDeadline: { not: null } },
        data: { responseDeadline: new Date(now.getTime() + RESPONSE_WINDOW_HOURS * 3600_000) },
      }),
      // It had been settled with credit before the chargeback: back to that.
      prisma.order.updateMany({
        where: { ...hold, creditEntries: { some: { reason: "DISPUTE_REFUND" } } },
        data: { disputeReason: null, disputeResolvedAt: now, disputeResolution: "CREDIT" },
      }),
      prisma.order.updateMany({ where: hold, data: { disputed: false, disputeReason: null } }),
    ]);
  }
  if (won && (purchase?.orderId || purchase?.creditGiftCents)) {
    await prisma.flag.updateMany({
      where: { dedupeKey: `chargeback:${dispute.id}`, status: "OPEN" },
      data: { status: "DISMISSED", resolvedAt: new Date() },
    });
    return;
  }
  if (!won) {
    await createFlag({
      kind: "DISPUTE",
      source: "SYSTEM",
      severity: 3,
      reason: `Card chargeback lost: ${money(dispute.amount)}`,
      details:
        `The bank kept ${money(dispute.amount)} with the card holder (Stripe dispute ${dispute.id}, ${dispute.status}). ` +
        (purchase ? `It paid for ${purchase.what}. ` : "") +
        (purchase?.creditGiftCents ? "Any frozen gift credit stays off the student's balance." : "If a package is on hold, decide in Disputes what the mentor should still be paid."),
      reporterId: purchase?.studentId ?? null,
      orderId: purchase?.orderId ?? null,
      dedupeKey: `chargeback-closed:${dispute.id}`,
      dedupeDays: 365,
    });
  }
}

// charge.refunded: refunds are only ever MentorsMD credit, so a card refund
// was made by hand in Stripe. The team checks the package's hours.
export async function cardRefunded(charge: Stripe.Charge) {
  const pi = idOf(charge.payment_intent as any);
  const purchase = pi ? await purchaseFor(pi) : null;
  // Money we owed this student (lib/owedRefunds.ts): it's gone back now.
  if (pi) {
    const refs = await paymentRefs(pi);
    await settleFromStripe(refs, charge.amount_refunded);
    await settleGiftsFromStripe(refs, charge.amount_refunded);
  }
  await createFlag({
    kind: "DISPUTE",
    source: "SYSTEM",
    severity: 2,
    reason: `Card refunded in Stripe: ${money(charge.amount_refunded)}`,
    details:
      `${money(charge.amount_refunded)} of ${money(charge.amount)} was refunded to the card in Stripe. ` +
      (purchase ? `It paid for ${purchase.what}. ` : `We couldn't match it to a purchase (payment ${pi || "unknown"}). `) +
      "If it was a package, check its hours so the mentor isn't paid for hours that were refunded.",
    reporterId: purchase?.studentId ?? null,
    orderId: purchase?.orderId ?? null,
    dedupeKey: `card-refund:${charge.id}:${charge.amount_refunded}`,
    dedupeDays: 365,
  });
}
