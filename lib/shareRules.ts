// MentorsMD's own share (Dec 2026): how much of the Stripe balance can go to
// MentorsMD's bank, and how much stays for mentors. Pure rules, no database
// code; lib/sharePayouts.ts does the work.
//
// Every sale lands in one Stripe balance. Mentors are paid from it on the
// 24th, for hours used (lib/payoutRules.ts). What stays in Stripe until then:
//   - the mentor's 70% of every hour bought and not paid out yet, used or
//     not, including packages held by a dispute;
//   - payouts that were worked out but not sent yet (failed or sending);
//   - 70% of the MentorsMD credit students can still spend: a mentor will be
//     paid for it, and no new money comes in when it's used;
//   - gifts the team still has to sort out, in full (they may be refunded);
//   - money owed back to students, in full (lib/owedRefunds.ts).
// Everything else is MentorsMD's: its 30%, minus Stripe's fees (Stripe has
// already taken those from the balance).
import { mentorShare } from "@/lib/fee";

export const SHARE_DAY = 25;
// Not worth a bank transfer below this.
export const SHARE_MIN_CENTS = 100;

export type HeldInput = {
  // Per package: what's unpaid at full price (unpaidValueCents).
  unpaidGrossCents: number[];
  // Mentor payouts not sent yet, already at 70%.
  unsentPayoutCents: number;
  // Credit students still have, plus credit set aside in open checkouts.
  creditCents: number;
  giftReviewCents: number;
  // Paid by students and owed back to them, in full.
  owedBackCents: number;
};

export function heldForMentors(h: HeldInput) {
  const hoursCents = h.unpaidGrossCents.reduce((s, g) => s + mentorShare(Math.max(0, g)), 0);
  const creditCents = mentorShare(Math.max(0, h.creditCents));
  const payoutsCents = Math.max(0, h.unsentPayoutCents);
  const giftsCents = Math.max(0, h.giftReviewCents);
  const owedBackCents = Math.max(0, h.owedBackCents);
  return { hoursCents, payoutsCents, creditCents, giftsCents, owedBackCents, totalCents: hoursCents + payoutsCents + creditCents + giftsCents + owedBackCents };
}

// What can go to the bank now. Money still clearing at Stripe counts toward
// what's held (it's here well before the next 24th), but only cleared money
// can be sent. Cleared money for payouts still to be sent stays put, so their
// retry isn't held up by the share.
export function sendableShare(b: { availableCents: number; pendingCents: number }, heldCents: number, unsentPayoutCents = 0) {
  return Math.max(0, Math.min(b.availableCents - unsentPayoutCents, b.availableCents + b.pendingCents - heldCents));
}
