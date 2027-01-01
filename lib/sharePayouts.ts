// Sends MentorsMD's own share of the Stripe balance to its bank once a
// month, on the 25th (the day after mentors are paid), and leaves the
// mentors' money in Stripe. The rules are in lib/shareRules.ts. Server only.
//
// Needs Stripe's own payout schedule set to MANUAL (Stripe -> Settings ->
// Payouts). On an automatic schedule Stripe sends the whole balance, the
// mentors' money included, so nothing is sent from here and the team is told.
//
// Once per month: each payout carries its period in Stripe's metadata, and
// Stripe is asked for it first, so the second run on the 25th can't send a
// second one.
import Stripe from "stripe";
import { realOnly } from "@/lib/realOnly";
import { stripe } from "@/lib/stripe";
import { reportError } from "@/lib/sentry";
import { payoutPeriod, periodLabel, unpaidValueCents } from "@/lib/payoutRules";
import { giftReviewCents, openOwedRefunds, owedCents } from "@/lib/owedRefunds";
import { SHARE_MIN_CENTS, heldForMentors, sendableShare } from "@/lib/shareRules";

const KIND = "mentorsmd_share";
const usd = (rows: { amount: number; currency: string }[]) => rows.filter((r) => r.currency === "usd").reduce((s, r) => s + r.amount, 0);

// Demo accounts' packages and credit aren't real money (lib/realOnly.ts).
async function moneyHeld() {
  const [orders, unsent, credit, openOrders, openTopUps, gifts, owedBack] = await Promise.all([
    realOnly.order.findMany({
      where: { kind: { not: null }, status: { in: ["IN_ESCROW", "COMPLETED"] } },
      select: {
        kind: true, status: true, rateCents: true, minutesPurchased: true, unusedMinutesPaid: true,
        hourEntries: { select: { minutes: true, voidedAt: true, payoutId: true } },
        creditEntries: { where: { reason: "DISPUTE_REFUND" }, select: { amountCents: true } },
      },
    }),
    realOnly.mentorPayout.aggregate({ where: { status: { not: "PAID" } }, _sum: { amountCents: true } }),
    realOnly.creditEntry.aggregate({ _sum: { amountCents: true } }),
    // Credit already taken by a checkout that isn't paid yet.
    realOnly.order.aggregate({ where: { status: "PENDING_PAYMENT" }, _sum: { creditAppliedCents: true } }),
    realOnly.hourTopUp.aggregate({ where: { status: "PENDING" }, _sum: { creditAppliedCents: true } }),
    giftReviewCents(),
    owedCents(),
  ]);
  return heldForMentors({
    unpaidGrossCents: orders.map(({ creditEntries, ...o }) => unpaidValueCents({ ...o, refundedCreditCents: creditEntries.reduce((s, c) => s + c.amountCents, 0) })),
    unsentPayoutCents: unsent._sum.amountCents || 0,
    creditCents: Math.max(0, credit._sum.amountCents || 0) + (openOrders._sum.creditAppliedCents || 0) + (openTopUps._sum.creditAppliedCents || 0),
    giftReviewCents: gifts,
    owedBackCents: owedBack,
  });
}

async function sharePayoutsSent() {
  const list = await stripe.payouts.list({ limit: 100, created: { gte: Math.floor(Date.now() / 1000) - 400 * 86400 } });
  return list.data.filter((p) => p.metadata?.kind === KIND);
}
const wentThrough = (p: Stripe.Payout) => p.status !== "failed" && p.status !== "canceled";

export async function shareSummary() {
  // The balance first, then what's owed: a sale landing in between is then
  // held for the mentor without being counted as money to send.
  const balance = await stripe.balance.retrieve();
  const [account, held, sent, owed] = await Promise.all([stripe.accounts.retrieve(), moneyHeld(), sharePayoutsSent(), openOwedRefunds()]);
  const availableCents = usd(balance.available);
  const pendingCents = usd(balance.pending);
  return {
    availableCents,
    pendingCents,
    held,
    owed,
    sendableCents: sendableShare({ availableCents, pendingCents }, held.totalCents, held.payoutsCents),
    // More is owed to mentors than Stripe holds: the next payouts could fail.
    shortCents: Math.max(0, held.totalCents - availableCents - pendingCents),
    manualSchedule: account.settings?.payouts?.schedule?.interval === "manual",
    sent: sent.map((p) => ({ id: p.id, period: p.metadata?.period || "", amountCents: p.amount, status: p.status, arrivesAt: new Date(p.arrival_date * 1000).toISOString(), error: p.failure_message })),
  };
}

export type ShareRunResult = { period: string; status: "sent" | "already_sent" | "nothing" | "not_manual" | "failed"; amountCents: number; error?: string };

export async function sendMonthlyShare(now: Date = new Date()): Promise<ShareRunResult> {
  const period = payoutPeriod(now);
  try {
    const earlier = (await sharePayoutsSent()).filter((p) => p.metadata?.period === period);
    const done = earlier.find(wentThrough);
    if (done) return { period, status: "already_sent", amountCents: done.amount };

    const s = await shareSummary();
    if (!s.manualSchedule) {
      const note = "[NEEDS MANUAL CHECK] MentorsMD's share wasn't sent: Stripe's payout schedule is automatic, so Stripe may send the mentors' money to the bank too. Set it to Manual in Stripe -> Settings -> Payouts.";
      console.error(note);
      await reportError(note, undefined, { period }, "fatal");
      return { period, status: "not_manual", amountCents: 0 };
    }
    if (s.sendableCents < SHARE_MIN_CENTS) return { period, status: "nothing", amountCents: 0 };

    const payout = await stripe.payouts.create(
      {
        amount: s.sendableCents,
        currency: "usd",
        description: `MentorsMD's share, ${periodLabel(period)} payouts`,
        metadata: { kind: KIND, period, heldForMentorsCents: String(s.held.totalCents) },
      },
      // The same key for two runs at once; a new one after a failed payout, and
      // each hour (Stripe remembers a refused request for a day).
      { idempotencyKey: `share-${period}-${earlier.length}-${new Date().getUTCHours()}` }
    );
    return { period, status: "sent", amountCents: payout.amount };
  } catch (err: any) {
    const note = `[NEEDS MANUAL CHECK] MentorsMD's share for ${period} wasn't sent to the bank: ${err?.message || err}. The mentors' money isn't affected.`;
    console.error(note, err);
    await reportError(note, err, { period }, "fatal");
    return { period, status: "failed", amountCents: 0, error: String(err?.message || "Stripe error") };
  }
}
