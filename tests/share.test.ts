// MentorsMD's share going to the bank on the 25th (lib/sharePayouts.ts), with a pretend Stripe and database.
import { test } from "node:test";
import assert from "node:assert/strict";

process.env.STRIPE_SECRET_KEY = "sk_test_pretend";
delete process.env.SENTRY_DSN;

test("the share is sent once a month, only on a manual schedule, and never the mentors' money", async () => {
  const { prisma } = await import("@/lib/prisma");
  const { stripe } = await import("@/lib/stripe");
  const { sendMonthlyShare } = await import("@/lib/sharePayouts");
  const { realOnly } = await import("@/lib/realOnly");
  const db = prisma as any, real = realOnly as any, s = stripe as any;
  const order = { kind: "HOURLY", status: "IN_ESCROW", rateCents: 7500, minutesPurchased: 60, unusedMinutesPaid: null, hourEntries: [], creditEntries: [] };
  let unsent = 0, owed = 0, interval = "manual", bankError = "";
  const sent: any[] = [];
  const realError = console.error;
  console.error = () => {};
  const swap = (o: any, k: string, v: any) => { const old = o[k]; o[k] = v; return () => { o[k] = old; }; };
  const undo = [
    swap(real.order, "findMany", async () => [order]),
    swap(real.order, "aggregate", async () => ({ _sum: { creditAppliedCents: null } })),
    swap(real.hourTopUp, "aggregate", async () => ({ _sum: { creditAppliedCents: null } })),
    swap(real.creditEntry, "aggregate", async () => ({ _sum: { amountCents: null } })),
    swap(db.owedRefund, "aggregate", async () => ({ _sum: { amountCents: owed || null } })),
    swap(db.owedRefund, "findMany", async () => []),
    swap(db.gift, "findMany", async () => []),
    swap(real.mentorPayout, "aggregate", async () => ({ _sum: { amountCents: unsent } })),
    swap(s.balance, "retrieve", async () => ({ available: [{ amount: 14064, currency: "usd" }], pending: [{ amount: 0, currency: "usd" }] })),
    swap(s.accounts, "retrieve", async () => ({ settings: { payouts: { schedule: { interval } } } })),
    swap(s.payouts, "list", async () => ({ data: sent })),
    swap(s.payouts, "create", async (p: any, o: any) => {
      if (bankError) throw new Error(bankError);
      const row = { id: `po_${sent.length}`, status: "pending", arrival_date: 1, failure_message: null, key: o.idempotencyKey, ...p };
      sent.push(row);
      return row;
    }),
  ];
  const now = new Date("2026-12-25T15:00:00Z");
  try {
    interval = "monthly";
    assert.equal((await sendMonthlyShare(now)).status, "not_manual");
    interval = "manual";
    bankError = "no bank account";
    assert.equal((await sendMonthlyShare(now)).status, "failed");
    bankError = "";
    assert.equal(sent.length, 0);

    // A failed mentor payout is held too: 14064 - 5250 - 5250.
    // Money owed back to a student is held in full.
    owed = 14064;
    assert.equal((await sendMonthlyShare(now)).status, "nothing");
    owed = 0;
    unsent = 5250;
    const first = await sendMonthlyShare(now);
    assert.deepEqual([first.status, first.amountCents, first.period], ["sent", 3564, "2026-12"]);
    unsent = 0;
    assert.equal((await sendMonthlyShare(now)).status, "already_sent");
    assert.equal(sent.length, 1);

    // The bank sent it back: the next run tries again, as a new payout.
    sent[0].status = "failed";
    assert.equal((await sendMonthlyShare(now)).amountCents, 8814);
    assert.notEqual(sent[0].key, sent[1].key);
    assert.equal((await sendMonthlyShare(new Date("2027-01-25T15:00:00Z"))).period, "2027-01");
  } finally {
    undo.forEach((u) => u());
    console.error = realError;
  }
});
