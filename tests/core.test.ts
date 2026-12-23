// The rules that must never break: prices, hours, credit, the 48 hours, payouts, booking times, emails and message safety.
// Run:  npm test        (no database, no network)
import { test } from "node:test";
import assert from "node:assert/strict";
import { priceFor, parseRateDollars, offerPrice } from "@/lib/pricing";
import { feeOf, mentorShare } from "@/lib/fee";
import { hoursSummary, splitCredit } from "@/lib/hours";
import { finishPhase, studentActionPatch, markCompleteBlocker, markCompletePatch } from "@/lib/finishing";
import { mentorPayoutPreview, payoutPeriod, nextPayoutDay, unpaidValueCents } from "@/lib/payoutRules";
import { heldForMentors, sendableShare } from "@/lib/shareRules";
import { generateSlots } from "@/lib/schedule";
import { zonedToUtc } from "@/lib/tz";
import { checkText } from "@/lib/moderation";
import { aiReview, readVerdict } from "@/lib/aiModeration";
import { codePlaces, handlePageError, isStaleCode } from "@/lib/clientError";
import { EMAILS, renderEmail, sampleValues, validateTemplate, renderBody } from "@/lib/emailTemplates";

test("prices and the 70/30 split", () => {
  assert.equal(priceFor(90, 8000), 12000);
  assert.equal(offerPrice({ kind: "BUNDLE", minutes: 300, rateCents: null }, 8000), 40000);
  for (const bad of ["49", "2001", "-60", "60.5", "1e9", "abc", ""]) assert.equal(parseRateDollars(bad), null, bad);
  assert.equal(parseRateDollars("$75"), 7500);
  for (let c = 0; c < 5000; c++) assert.equal(feeOf(c) + mentorShare(c), c);
  assert.equal(mentorShare(80000), 56000);
});

test("credit is used first and never overspent", () => {
  assert.deepEqual(splitCredit(10000, 0), { creditCents: 0, chargeCents: 10000 });
  assert.deepEqual(splitCredit(10000, 20000), { creditCents: 10000, chargeCents: 0 });
  assert.deepEqual(splitCredit(10000, 9990), { creditCents: 9950, chargeCents: 50 }); // Stripe's 50-cent minimum
  for (let b = -5; b < 600; b++) { const s = splitCredit(300, b); assert.equal(s.creditCents + s.chargeCents, 300); assert.ok(s.creditCents <= Math.max(0, b)); assert.ok(s.chargeCents === 0 || s.chargeCents >= 50); }
});

const start = new Date("2030-01-01T10:00:00Z"), end = new Date("2030-01-01T11:00:00Z");
test("hours: booked calls count until they're logged; voided and freed ones don't", () => {
  const call = { id: "c1", startTime: start, endTime: end, status: "BOOKED", kind: "ORDER" };
  assert.equal(hoursSummary({ minutesPurchased: 120, callBookings: [call] }).left, 60);
  assert.equal(hoursSummary({ minutesPurchased: 120, callBookings: [call], hourEntries: [{ type: "CALL", minutes: 60, callBookingId: "c1" }] }).left, 60);
  assert.equal(hoursSummary({ minutesPurchased: 120, callBookings: [{ ...call, status: "CANCELLED" }] }).left, 120);
  assert.equal(hoursSummary({ minutesPurchased: 120, hourEntries: [{ type: "WRITTEN", minutes: 60, voidedAt: start }] }).left, 120);
  assert.equal(hoursSummary({ minutesPurchased: 30, hourEntries: [{ type: "WRITTEN", minutes: 60 }] }).left, 0);
});

const working = { status: "IN_ESCROW", disputed: false, markedCompleteAt: null, responseDeadline: null, approvedAt: null, lastCallUsedAt: null, lastRevisionUsedAt: null };
test("the 48 hours: approve, one last request, dispute", () => {
  assert.equal(finishPhase(working), "WORKING");
  const asked = { ...working, ...markCompletePatch(start) };
  assert.equal(finishPhase(asked), "AWAITING_STUDENT");
  assert.equal(asked.responseDeadline.getTime() - start.getTime(), 48 * 3600_000);
  assert.ok("error" in studentActionPatch(working, "APPROVE", ""));
  assert.ok("patch" in studentActionPatch(asked, "APPROVE", ""));
  assert.ok("error" in studentActionPatch(asked, "LAST_REVISION", "  "));
  assert.ok("patch" in studentActionPatch(asked, "LAST_REVISION", "Fix the ending"));
  assert.ok("error" in studentActionPatch({ ...asked, lastCallUsedAt: start }, "LAST_REVISION", "again"));
  assert.equal(finishPhase({ ...asked, disputed: true }), "DISPUTED");
  assert.ok(markCompleteBlocker({ ...working, upcomingCalls: 1 }));
  assert.equal(markCompleteBlocker(working), null);
});

test("payouts: used hours monthly, unused on approval, held in a dispute, never twice", () => {
  const cutoff = new Date("2026-12-24T14:00:00Z");
  const entry = (id: string, x: object = {}) => ({ id, minutes: 60, voidedAt: null, payoutId: null, createdAt: new Date("2026-12-10"), ...x });
  const o = { id: "o", status: "IN_ESCROW", kind: "BUNDLE", rateCents: 8000, minutesPurchased: 300, approvedAt: null, disputed: false, disputeResolvedAt: null, unusedMinutesPaid: null, hourEntries: [entry("a"), entry("b", { voidedAt: cutoff }), entry("c", { payoutId: "p" }), entry("d", { createdAt: new Date("2026-12-25") })], refundedCreditCents: 0 } as any;
  assert.equal(mentorPayoutPreview([o], cutoff).amountCents, 5600);
  assert.equal(mentorPayoutPreview([{ ...o, disputed: true }], cutoff).amountCents, 0);
  assert.equal(mentorPayoutPreview([{ ...o, status: "REFUNDED" }], cutoff).amountCents, 0);
  const done = { ...o, status: "COMPLETED", approvedAt: new Date("2026-12-20") };
  assert.equal(mentorPayoutPreview([done], cutoff).grossCents, 8000 * 4); // everything but the hour already paid
  assert.equal(mentorPayoutPreview([{ ...done, refundedCreditCents: 999999 }], cutoff).amountCents, 0);
  assert.equal(mentorPayoutPreview([{ ...done, unusedMinutesPaid: 120 }], cutoff).lines.length, 0);
  assert.equal(payoutPeriod(new Date("2026-12-24T04:59:00Z")), "2026-11"); // still the 23rd in New York
  assert.equal(payoutPeriod(new Date("2026-12-24T14:00:00Z")), "2026-12");
  assert.equal(nextPayoutDay(new Date("2027-01-01T00:00:00Z")), "2027-01-24");
});

test("MentorsMD's share: the mentors' 70% never leaves Stripe before they're paid", () => {
  const none = { unpaidGrossCents: [], unsentPayoutCents: 0, creditCents: 0, giftReviewCents: 0, owedBackCents: 0 };
  // One $75 hour is bought and not used yet.
  const held = heldForMentors({ ...none, unpaidGrossCents: [7500] }).totalCents;
  assert.equal(held, 5250);
  assert.equal(sendableShare({ availableCents: 14064, pendingCents: 0 }, held), 8814);
  // A $100 sale still clearing: its 70% is held against the clearing money.
  assert.equal(sendableShare({ availableCents: 5000, pendingCents: 9680 }, 7000), 5000);
  // Not enough for mentors: nothing goes to the bank.
  assert.equal(sendableShare({ availableCents: 5000, pendingCents: 0 }, 5250), 0);
  assert.equal(sendableShare({ availableCents: -300, pendingCents: 0 }, 0), 0);
  assert.equal(heldForMentors({ unpaidGrossCents: [10000, -5], unsentPayoutCents: 5250, creditCents: 10000, giftReviewCents: 7500, owedBackCents: 2500 }).totalCents, 7000 + 5250 + 7000 + 7500 + 2500);
  // Cleared money for a payout waiting to be retried isn't sent to the bank.
  assert.equal(sendableShare({ availableCents: 6000, pendingCents: 9000 }, 9000, 5250), 750);
  // Whatever is sent, what's left covers the mentors.
  for (let a = 0; a < 20000; a += 613) for (let p = 0; p < 9000; p += 877) for (let h = 0; h < 25000; h += 991) {
    const out = sendableShare({ availableCents: a, pendingCents: p }, h);
    assert.ok(out >= 0 && out <= a);
    if (out) assert.ok(a + p - out >= h);
  }
  // A partly paid package holds only the unpaid part.
  assert.equal(unpaidValueCents({ kind: "BUNDLE", status: "IN_ESCROW", rateCents: 8000, minutesPurchased: 300, hourEntries: [{ minutes: 60, payoutId: "p" }, { minutes: 60 }] }), 32000);
});

test("booking times hold on clock-change days", () => {
  assert.equal(zonedToUtc("2027-03-14", "09:00", "America/New_York").toISOString(), "2027-03-14T13:00:00.000Z");
  assert.equal(zonedToUtc("2027-11-07", "09:00", "America/New_York").toISOString(), "2027-11-07T14:00:00.000Z");
  for (const day of ["2027-03-14", "2027-11-07"]) {
    const slots = generateSlots({ weeklyHours: { "0": [["09:00", "12:00"]] }, timeZone: "America/New_York", bufferMinutes: 0, minNoticeHours: 0, daysOff: [], busyRanges: [], busy: [], lengthMinutes: 60, now: new Date(`${day}T05:00:00Z`), horizonDays: 0 });
    assert.equal(slots.length, 5);
    assert.equal(new Set(slots.map(Number)).size, 5);
  }
  const busy = [{ s: Date.parse("2027-01-04T15:00:00Z"), e: Date.parse("2027-01-04T16:00:00Z") }];
  const slots = generateSlots({ weeklyHours: { "1": [["09:00", "13:00"]] }, timeZone: "America/New_York", bufferMinutes: 15, minNoticeHours: 0, daysOff: [], busyRanges: [], busy, lengthMinutes: 60, now: new Date("2027-01-04T06:00:00Z"), horizonDays: 0 });
  for (const s of slots) assert.ok(+s >= busy[0].e + 15 * 60_000 || +s + 3600_000 <= busy[0].s - 15 * 60_000);
});

test("every email renders, is valid and can't be tampered with", () => {
  for (const d of Object.values(EMAILS)) {
    assert.deepEqual(validateTemplate(d, d), [], d.key);
    const { html, subject } = renderEmail(d, d, sampleValues(d));
    assert.ok(subject && html.includes("<h1") && !html.includes("{{") && !html.includes("undefined"), d.key);
  }
  const evil = renderBody({ vars: [{ name: "n", label: "", sample: "" }] }, "Hi {{n}}", { n: '<a href="https://evil.example">click</a>' });
  assert.ok(!evil.includes("<a "));
});

test("messages: contact details and ghostwriting are noticed, normal talk isn't", () => {
  const bad = ["email me at jane@gmail.com", "my number is 412-555-0123", "can you write my personal statement for me", "pay me on venmo instead"];
  for (const t of bad) assert.ok(checkText(t).findings.length, t);
  for (const t of ["Thanks, the second paragraph is much stronger!", "Can we move our call to Tuesday?"]) assert.equal(checkText(t).findings.length, 0, t);
});

import { safeText, safeValues } from "@/lib/safeText";
import { readBody } from "@/lib/body";
test("odd text and odd requests never reach the database", async () => {
  assert.equal(safeText("a\u0000b"), "ab");
  assert.equal(safeText("hi 😀".slice(0, 4)), "hi ");
  assert.equal(safeText("ok 😀"), "ok 😀");
  const d = new Date();
  assert.deepEqual(safeValues({ where: { name: "x\u0000", in: ["\ud83d"] }, at: d }), { where: { name: "x", in: [""] }, at: d });
  for (const body of ["null", "5", '"x"', "", "{bad"]) assert.deepEqual(await readBody(new Request("http://x", { method: "POST", body })), {});
});

test("the AI safety check asks again when a reply can't be read, and only once", async () => {
  assert.equal(readVerdict(""), null);
  assert.equal(readVerdict("I can't tell."), null);
  assert.equal(readVerdict('{"flag": true, "category": "SC'), null);
  const good = '{"flag": true, "category": "SCAM", "severity": 3, "reason": "Fraud", "quote": "x"}';
  assert.equal(readVerdict("```json\n" + good + "\n```")?.category, "SCAM");

  const realFetch = globalThis.fetch, realError = console.error, realKey = process.env.ANTHROPIC_API_KEY;
  process.env.ANTHROPIC_API_KEY = "test";
  console.error = () => {};
  try {
    const run = async (replies: string[]) => {
      let calls = 0;
      globalThis.fetch = (async () => new Response(JSON.stringify({ stop_reason: "end_turn", content: [{ type: "text", text: replies[calls++] }] }))) as typeof fetch;
      return { v: await aiReview("hello", "message"), calls };
    };
    const second = await run(["", good]);
    assert.equal(second.v?.flag, true);
    assert.equal(second.calls, 2);
    const first = await run([good]);
    assert.equal(first.calls, 1);
    const never = await run(["", "", good]);
    assert.equal(never.v, null);
    assert.equal(never.calls, 2);
  } finally {
    globalThis.fetch = realFetch;
    console.error = realError;
    if (realKey === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = realKey;
  }
});

test("crash reports carry places in our code, never the message", () => {
  const chrome = "TypeError: secret@example.com is bad\n    at a (https://www.mentorsmd.com/_next/static/chunks/app/mentors/%5Bid%5D/page-1a2b.js:1:4207)\n    at https://www.mentorsmd.com/_next/static/chunks/99-ff.js?dpl=dpl_1:2:33\n    at x (chrome-extension://abc/y.js:1:1)";
  assert.deepEqual(codePlaces(chrome), ["/_next/static/chunks/app/mentors/%5Bid%5D/page-1a2b.js:1:4207", "/_next/static/chunks/99-ff.js:2:33"]);
  assert.deepEqual(codePlaces("a@https://www.mentorsmd.com/_next/static/chunks/99-ff.js:2:33"), ["/_next/static/chunks/99-ff.js:2:33"]);
  assert.deepEqual(codePlaces(undefined), []);
  assert.equal(isStaleCode({ name: "ChunkLoadError" }), true);
  assert.equal(isStaleCode({ name: "Error", message: "Loading chunk 12 failed." }), true);
  assert.equal(isStaleCode({ name: "TypeError", message: "x" }), false);
});

test("a page whose code can't load reloads once, then reports", () => {
  const g = globalThis as any;
  const store = new Map<string, string>();
  const sent: any[] = [];
  let reloads = 0;
  const realFetch = g.fetch;
  g.window = { location: { pathname: "/gift", reload: () => reloads++ } };
  g.sessionStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) };
  g.fetch = async (_: string, o: any) => (sent.push(JSON.parse(o.body)), new Response("{}"));
  try {
    const plain = Object.assign(new Error("typed words"), { name: "TypeError" });
    handlePageError(plain, "page");
    assert.equal(reloads, 0);
    assert.equal(sent.length, 1);
    assert.ok(!JSON.stringify(sent[0]).includes("typed words"));
    // Already reloaded a moment ago (the page came back broken): report it, don't loop.
    store.set("mmd-reloaded-at", String(Date.now()));
    const stale = Object.assign(new Error("Loading chunk 1 failed."), { name: "ChunkLoadError" });
    handlePageError(stale, "global");
    assert.equal(reloads, 0);
    assert.equal(sent.length, 2);
    store.clear();
    handlePageError(stale, "global");
    assert.equal(reloads, 1);
    assert.equal(sent.length, 2);
  } finally {
    g.fetch = realFetch;
    delete g.window;
    delete g.sessionStorage;
  }
});
