// Consent pauses, chargeback holds, credit given back and call outcomes. A stand-in for the database records what the
// real code asks it to do, so these run with no database and no network (nothing here has a real key either).
import { before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { attendanceForCall, classifyCall } from "@/lib/callOutcomes";
import { callFits } from "@/lib/hours";

type Call = { model: string; method: string; args: any };
let calls: Call[] = [];
let answers: Record<string, (args: any) => any> = {};
const DEFAULTS: Record<string, any> = { findMany: [], count: 0, updateMany: { count: 1 }, create: { id: "new" }, aggregate: { _sum: { amountCents: 0 } } };
const model = (name: string) =>
  new Proxy({}, { get: (_t, method: string) => (args: any) => {
    calls.push({ model: name, method, args });
    const answer = answers[`${name}.${method}`];
    return Promise.resolve().then(() => (answer ? answer(args) : DEFAULTS[method] ?? null));
  } });
const db: any = new Proxy({}, { get: (_t, key: string) => {
  if (key === "then") return undefined;
  if (key === "$transaction") return (work: any) => (typeof work === "function" ? work(db) : Promise.all(work));
  if (key === "$executeRaw") return async () => 0;
  return model(key);
} });
const did = (what: string) => calls.filter((c) => `${c.model}.${c.method}` === what).map((c) => c.args);

const HOURS = 3600_000;
const NOT_PAUSED = { OR: [{ minorStatus: null }, { minorStatus: "CONSENTED" }] };
before(() => {
  for (const k of ["RESEND_API_KEY", "DAILY_API_KEY", "STRIPE_SECRET_KEY"]) delete process.env[k];
  (globalThis as any).prisma = db;
  console.error = () => {}; // emails can't go out here, and say so
});
beforeEach(() => { calls = []; answers = {}; });

const order = (x: object = {}) => ({
  id: "o1", kind: "BUNDLE", status: "IN_ESCROW", disputed: false, disputeResolvedAt: null, buyerId: "s1", sellerId: "m1", amount: 10000, minutesPurchased: 600, packageTitle: "Essays",
  markedCompleteAt: null, responseDeadline: null, approvedAt: null, lastCallUsedAt: null, lastRevisionUsedAt: null,
  gig: { title: "Essays" }, buyer: { id: "s1", name: "Sam Lee", email: "s@example.com", minorStatus: null }, seller: { name: "Mia Fox", email: "m@example.com" },
  callBookings: [], topUps: [], creditEntries: [], ...x,
});

test("a paused student's package can't be marked complete, and isn't auto-approved", async () => {
  const { markWorkComplete, runAutoApprovals } = await import("@/lib/orderFinish");
  answers["order.findUnique"] = () => order();
  for (const minorStatus of ["WITHDRAWN", "PENDING"]) {
    answers["user.findUnique"] = () => ({ minorStatus });
    await assert.rejects(markWorkComplete("o1", "m1"), /paused/);
  }
  assert.equal(did("order.updateMany").length, 0);
  for (const minorStatus of [null, "CONSENTED"]) {
    answers["user.findUnique"] = () => ({ minorStatus });
    await markWorkComplete("o1", "m1");
  }
  assert.equal(did("order.updateMany").length, 2);

  calls = [];
  answers["order.findMany"] = () => [order({ markedCompleteAt: new Date(0), responseDeadline: new Date(1) })];
  await runAutoApprovals();
  // Both when looking and again in the update itself.
  assert.deepEqual(did("order.findMany")[0].where.buyer, NOT_PAUSED);
  assert.deepEqual(did("order.updateMany")[0].where.buyer, NOT_PAUSED);
});

test("consent coming back gives a waiting package a fresh 48 hours", async () => {
  const { giveConsent, runDailyMinorChecks } = await import("@/lib/minors");
  const consent = { id: "c1", userId: "s1", status: "PENDING", expiresAt: new Date(Date.now() + HOURS), parentName: "Pat", parentEmail: "p@example.com", user: { id: "s1", name: "Sam", email: "s@example.com", minorStatus: "PENDING" } };
  answers["parentConsent.findUnique"] = () => consent;
  const t = Date.now();
  assert.deepEqual(await giveConsent("a".repeat(64), "Pat Lee", { ip: null, userAgent: null }), { ok: true });
  const [u] = did("order.updateMany");
  assert.equal(u.where.buyerId, "s1");
  assert.deepEqual(u.where.markedCompleteAt, { not: null });
  assert.ok(Math.abs(u.data.responseDeadline.getTime() - t - 48 * HOURS) < 5000);

  // Turning 18: only someone who was paused; and one failing doesn't stop the next.
  calls = [];
  const now = new Date("2030-01-02T08:00:00Z");
  const kid = (id: string, minorStatus: string) => ({ id, name: id, email: `${id}@example.com`, dateOfBirth: new Date("2012-01-01"), minorStatus });
  answers["user.findMany"] = () => [kid("bad", "WITHDRAWN"), kid("fine", "CONSENTED"), kid("was-paused", "WITHDRAWN")];
  answers["user.update"] = (a) => { if (a.where.id === "bad") throw new Error("database blip"); return {}; };
  assert.equal((await runDailyMinorChecks(now)).adults, 2);
  assert.deepEqual(did("order.updateMany").map((a) => a.where.buyerId), ["bad", "was-paused"]);
});

test("refund as credit: an open dispute, or a student whose parent said no", async () => {
  const { refundAsCredit } = await import("@/lib/creditAdmin");
  const { CONSENT_GONE_STUDENT } = await import("@/lib/gate");
  const admin = { id: "a1", name: "Admin" };
  const as = (x: object, minorStatus: string | null = null) => { answers["order.findUnique"] = () => order({ ...x, buyer: { ...order().buyer, minorStatus } }); };
  for (const [x, minor] of [[{}, null], [{}, "CONSENTED"], [{}, "PENDING"], [{ status: "COMPLETED" }, "WITHDRAWN"], [{ status: "RELEASED" }, "WITHDRAWN"]] as [object, string | null][]) {
    as(x, minor);
    await assert.rejects(refundAsCredit("o1", admin, 5000, ""), /Refund as credit is for/);
  }
  assert.equal(did("creditEntry.create").length, 0);

  answers["user.count"] = () => 1; // consent refused or lost
  as({}, "WITHDRAWN");
  await assert.rejects(refundAsCredit("o1", admin, 10001, ""), /At most/);
  assert.equal((await refundAsCredit("o1", admin, 10000, "")).full, true);
  const [claim] = did("order.updateMany");
  assert.deepEqual(claim.where, { id: "o1", minutesPurchased: 600, status: "IN_ESCROW", disputed: false, buyer: CONSENT_GONE_STUDENT });
  assert.equal(claim.data.status, "REFUNDED");
  assert.equal(did("creditEntry.create")[0].data.amountCents, 10000);
  assert.equal(did("adminAction.create").length, 1);
  assert.equal(did("flag.updateMany").length, 0); // never counts against the mentor

  // Someone else settled it first: no credit.
  calls = [];
  answers["order.updateMany"] = () => ({ count: 0 });
  await assert.rejects(refundAsCredit("o1", admin, 10000, ""), /just changed/);
  assert.equal(did("creditEntry.create").length, 0);

  // A dispute works as before.
  calls = [];
  answers = {};
  as({ disputed: true });
  await refundAsCredit("o1", admin, 4000, "");
  assert.equal(did("order.updateMany")[0].where.disputed, true);
  assert.equal(did("flag.updateMany").length, 1);
});

test("chargebacks hold a package with an old settled dispute, and winning gives 48 fresh hours", async () => {
  const { chargebackClosed, chargebackOpened } = await import("@/lib/chargebacks");
  answers["order.findFirst"] = () => ({ id: "o1", buyerId: "s1", sellerId: "m1" });
  const dispute: any = { id: "dp_1", payment_intent: "pi_1", amount: 10000, status: "won" };
  // Stripe is asked how it stands now; one that's settled holds nothing.
  process.env.STRIPE_SECRET_KEY = "sk_test_none";
  const { stripe } = await import("@/lib/stripe");
  let now = "won";
  (stripe.disputes as any).retrieve = async () => ({ ...dispute, status: now });
  await chargebackOpened(dispute);
  assert.equal(did("order.updateMany").length, 0);
  now = "needs_response";
  await chargebackOpened(dispute);
  assert.deepEqual(did("order.updateMany")[0].where.OR, [{ disputed: false }, { disputeResolvedAt: { not: null } }]);
  assert.equal(did("order.updateMany")[0].data.disputeResolvedAt, null);
  // Lost before we ever heard of it: still held, but only the first time.
  calls = [];
  now = "lost";
  await chargebackOpened(dispute);
  assert.equal(did("order.updateMany")[0].data.disputed, true);
  calls = [];
  answers["flag.count"] = () => 1;
  await chargebackOpened(dispute);
  assert.equal(did("order.updateMany").length, 0);

  calls = [];
  const t = Date.now();
  await chargebackClosed(dispute);
  const [clock, settled, lift] = did("order.updateMany");
  assert.ok(Math.abs(clock.data.responseDeadline.getTime() - t - 48 * HOURS) < 5000);
  assert.equal(clock.where.status, "IN_ESCROW");
  assert.equal(settled.data.disputeResolution, "CREDIT");
  assert.deepEqual(lift.data, { disputed: false, disputeReason: null });
  for (const a of [clock, settled, lift]) assert.match(a.where.disputeReason.contains, /dp_1/); // only this chargeback's own hold
});

test("a cancelled checkout gives its credit back once, together with the cancelling", async () => {
  const { cancelUnpaid } = await import("@/lib/hourCheckout");
  answers["creditEntry.findFirst"] = () => ({ userId: "s1" });
  answers["creditEntry.findMany"] = () => [{ amountCents: -2500 }];
  assert.equal(await cancelUnpaid({ orderId: "o1" }), true);
  assert.equal(did("creditEntry.create")[0].data.amountCents, 2500);
  // Giving it back fails: the whole thing fails, so it can be tried again.
  answers["creditEntry.create"] = () => { throw new Error("database blip"); };
  await assert.rejects(cancelUnpaid({ topUpId: "t1" }), /database blip/);
  // Already paid or cancelled: nothing is given back.
  calls = [];
  answers["order.updateMany"] = () => ({ count: 0 });
  assert.equal(await cancelUnpaid({ orderId: "o1" }), false);
  assert.equal(did("creditEntry.create").length, 0);
});

test("only old, unpaid checkouts with no Stripe id at all are swept up", async () => {
  const { cancelNeverStarted } = await import("@/lib/hourCheckout");
  answers["order.findMany"] = () => [{ id: "o1" }];
  answers["hourTopUp.findMany"] = () => [{ id: "t1" }];
  // The top-up got its Stripe id (or was paid) between looking and updating.
  answers["hourTopUp.updateMany"] = () => ({ count: 0 });
  const now = new Date("2030-01-02T00:00:00Z");
  assert.deepEqual(await cancelNeverStarted(now), { cancelled: 1, errors: 0 });
  const [o] = did("order.findMany"), [t] = did("hourTopUp.findMany");
  assert.equal(o.where.createdAt.lt.getTime(), now.getTime() - 24 * HOURS);
  for (const w of [o.where, did("order.updateMany")[0].where]) {
    assert.equal(w.status, "PENDING_PAYMENT");
    assert.equal(w.stripePaymentIntentId, null);
    assert.equal(w.paidAt, null);
  }
  for (const w of [t.where, did("hourTopUp.updateMany")[0].where]) {
    assert.equal(w.status, "PENDING");
    assert.equal(w.stripeSessionId, null);
    assert.equal(w.stripePaymentIntentId, null);
    assert.equal(w.paidAt, null);
  }
});

test("paused calls: no moving them and no reminders", async () => {
  const { rescheduleCall } = await import("@/lib/callBooking");
  const { runCallReminders } = await import("@/lib/callReminders");
  answers["user.findUnique"] = () => ({ minorStatus: "WITHDRAWN" });
  const o: any = order({ callBookings: [{ id: "c1", status: "BOOKED", startTime: new Date(), endTime: new Date() }] });
  for (const isMentor of [true, false]) await assert.rejects(rescheduleCall(o, "c1", new Date(Date.now() + 48 * HOURS), { id: "x", isMentor }), /paused/);
  assert.equal(did("callBooking.updateMany").length, 0);
  await runCallReminders();
  const [packages, intros] = did("callBooking.findMany")[0].where.AND[0].OR;
  // Nor for someone removed, deleted or on a safety hold.
  const canJoin = { removedByAdmin: false, deletedAt: null, safetyHoldAt: null };
  assert.deepEqual(packages.order.buyer, { ...NOT_PAUSED, ...canJoin });
  assert.deepEqual(packages.order.seller, canJoin);
  assert.deepEqual(intros.student, { ...NOT_PAUSED, ...canJoin });
});

test("a call moved after someone joined: the old visit doesn't count", () => {
  const start = new Date("2030-01-02T15:00:00Z"), end = new Date("2030-01-02T16:00:00Z");
  const at = (min: number) => new Date(start.getTime() + min * 60_000);
  const on = (attendance: any[]) => classifyCall({ start, end, studentId: "s", mentorId: "m", attendance, webhookOn: true });
  const student = { userId: "s", joinedAt: at(1), leftAt: at(15) };
  const yesterday = at(-24 * 60);
  assert.equal(on([{ userId: "m", joinedAt: yesterday, leftAt: null }, student]), "MENTOR_NO_SHOW");
  assert.equal(on([{ userId: "s", joinedAt: yesterday, leftAt: null }, { userId: "m", joinedAt: at(0), leftAt: at(20) }]), "STUDENT_NO_SHOW");
  assert.equal(on([{ userId: "m", joinedAt: yesterday, leftAt: null }]), "NOBODY_JOINED");
  // The usual few minutes early, and staying on through a short move, still count.
  assert.equal(on([{ userId: "m", joinedAt: at(-10), leftAt: at(60) }, { ...student, leftAt: at(60) }]), "HELD");
  assert.equal(on([{ userId: "m", joinedAt: at(-35), leftAt: at(60) }, { ...student, leftAt: at(60) }]), "HELD");
  assert.equal(attendanceForCall([{ joinedAt: at(-16) }, { joinedAt: at(-15) }], start).length, 1);
});

test("a freed call can only be counted again if its hours are still there", () => {
  const call = (id: string, x: object = {}) => ({ id, startTime: "2030-01-01T10:00:00Z", endTime: "2030-01-01T11:00:00Z", status: "BOOKED", kind: "ORDER", outcome: "MENTOR_NO_SHOW", ...x });
  const written = (minutes: number) => ({ type: "WRITTEN", minutes });
  const voided = { type: "CALL", minutes: 60, callBookingId: "c1", voidedAt: new Date() };
  assert.equal(callFits({ minutesPurchased: 60, callBookings: [call("c1")] }, "c1"), true);
  assert.equal(callFits({ minutesPurchased: 60, callBookings: [call("c1")], hourEntries: [written(30)] }, "c1"), false);
  assert.equal(callFits({ minutesPurchased: 60, callBookings: [call("c1"), call("c2", { outcome: null })], hourEntries: [voided] }, "c1"), false);
  assert.equal(callFits({ minutesPurchased: 120, callBookings: [call("c1"), call("c2", { outcome: null })], hourEntries: [voided] }, "c1"), true);
  // Waiting for a decision: its own reserved hour doesn't count against it.
  assert.equal(callFits({ minutesPurchased: 60, callBookings: [call("c1", { outcome: "NOBODY_JOINED" })] }, "c1"), true);
});

test("safety flags: each finding is its own, and an alert that reached nobody is tried again", async () => {
  const { createFlagsForFindings, emailAdminsAboutFlag, textKey } = await import("@/lib/flags");
  const finding = (reason: string, severity: 1 | 3) => ({ kind: "OFF_SITE" as const, severity, reason, matches: [] });
  answers["flag.create"] = () => ({ id: "f", severity: 1 });
  await createFlagsForFindings([finding("mild", 1), finding("pay outside", 3)], { dedupeKey: "profile:m1:abc" });
  assert.equal(new Set(did("flag.create").map((a) => a.data.dedupeKey)).size, 2);
  assert.notEqual(textKey("same size a"), textKey("same size b"));

  calls = [];
  answers["flag.findUnique"] = () => ({ id: "f", kind: "OFF_SITE", reason: "r", evidence: null, details: null, subject: null });
  answers["user.findMany"] = () => [{ email: "a@example.com", adminRole: "OWNER", adminCustomRole: null }]; // the email fails: no key
  await emailAdminsAboutFlag("f");
  assert.equal(did("flag.updateMany").at(-1).data.emailedAt, null);
});

test("Notebook time goes on a package that has the hours", async () => {
  const { activeOrderBetween } = await import("@/lib/writing");
  const pack = (id: string, minutesPurchased: number) => ({ id, minutesPurchased, hourEntries: [], callBookings: [] });
  answers["order.findMany"] = () => [pack("newest", 30), pack("older", 120)];
  assert.equal((await activeOrderBetween("s1", "m1", 60))?.id, "older");
  assert.equal((await activeOrderBetween("s1", "m1", 30))?.id, "newest");
  assert.equal((await activeOrderBetween("s1", "m1", 600))?.id, "newest"); // none has it: the usual "no hours left" message
  answers["order.findMany"] = () => [];
  assert.equal(await activeOrderBetween("s1", "m1", 60), null);
});

test("our team can change a parent or guardian, and the earlier person's links stop working", async () => {
  const { changeParent } = await import("@/lib/minors");
  const student = { id: "s1", name: "Sam Lee", email: "s@example.com" };
  const parent = { name: "Ana Lee", email: "ana@example.com", phone: "555-010-2000" };
  // The same person, who already consented: nothing changes.
  answers["parentConsent.findFirst"] = () => ({ status: "CONSENTED", parentName: "Ana Lee", parentEmail: "Ana@example.com" });
  assert.ok("error" in (await changeParent(student, parent, "typo", "a1")));
  assert.equal(did("parentConsent.create").length + did("user.update").length, 0);
  // Someone else, whatever the earlier person answered.
  for (const status of ["CONSENTED", "PENDING", "DECLINED", "WITHDRAWN"]) {
    calls = [];
    answers["parentConsent.findFirst"] = () => ({ status, parentName: "Bo Lee", parentEmail: "bo@example.com" });
    assert.ok("ok" in (await changeParent(student, parent, "wrong email", "a1")));
    const off = did("parentConsent.updateMany")[0];
    assert.deepEqual(off.data, { status: "REPLACED", viewToken: null });
    assert.ok(off.where.status.in.includes("CONSENTED") && !off.where.status.in.includes("DECLINED"));
    assert.equal(did("user.update")[0].data.minorStatus, "PENDING");
    assert.equal(did("parentConsent.create")[0].data.parentEmail, "ana@example.com");
  }
});

test("a parent's no is saved with the pause, and never over a consent signed first", async () => {
  const { declineConsent, withdrawConsent } = await import("@/lib/minors");
  const consent = { id: "c1", userId: "s1", status: "PENDING", expiresAt: new Date(Date.now() + HOURS), parentName: "Pat", parentEmail: "p@example.com", parentPhone: "", user: { id: "s1", name: "Sam", email: "s@example.com", minorStatus: "PENDING" } };
  answers["parentConsent.findUnique"] = () => consent;
  assert.deepEqual(await declineConsent("a".repeat(64)), { ok: true });
  assert.deepEqual(did("parentConsent.updateMany")[0].where, { id: "c1", status: "PENDING" });
  assert.equal(did("user.updateMany")[0].data.minorStatus, "WITHDRAWN");
  // Signed (or withdrawn) in the meantime: the account isn't touched.
  answers["parentConsent.updateMany"] = () => ({ count: 0 });
  calls = [];
  assert.ok("error" in (await declineConsent("a".repeat(64))));
  answers["parentConsent.findUnique"] = () => ({ ...consent, status: "CONSENTED" });
  assert.ok("error" in (await withdrawConsent("a".repeat(64))));
  assert.equal(did("user.updateMany").length, 0);
});

test("under 13: every gift package is stopped and the team told, however they got there", async () => {
  const { applyDobAndAgreement } = await import("@/lib/signupFlow");
  answers["gift.findMany"] = () => [{ id: "g1", orderId: "o1", kind: "PACKAGE", packageTitle: "Essays", parentName: "Pat", parentEmail: "p@example.com", amountCents: 5000 }];
  const dob = new Date(Date.now() - 11 * 365 * 24 * HOURS);
  const r = await applyDobAndAgreement({ id: "s1", name: "Sam", email: "s@example.com", role: "BUYER" }, dob, null, "GATE", { ip: null, userAgent: null });
  assert.deepEqual(r, { ok: false, under13: true });
  assert.equal(did("order.updateMany")[0].data.status, "REFUNDED");
  assert.equal(did("gift.updateMany")[0].data.status, "NEEDS_REVIEW");
  assert.equal(did("flag.create").length, 1);
});

test("a failed payout isn't sent again while one of its packages is disputed", async () => {
  const { retryPayout } = await import("@/lib/payouts");
  process.env.STRIPE_SECRET_KEY = "sk_test_none";
  const { stripe } = await import("@/lib/stripe");
  let sent = 0;
  (stripe.transfers as any).list = async () => ({ data: [] });
  (stripe.transfers as any).create = async () => { sent++; return { id: "tr_1" }; };
  answers["mentorPayout.findUnique"] = () => ({ id: "p1", mentorId: "m1", status: "FAILED", period: "2026-12", amountCents: 100, minutes: 60, claimedAt: null, createdAt: new Date(), error: "x", mentor: { id: "m1", name: "Mia", email: "m@example.com", stripeAccountId: "acct_1" } });
  answers["order.count"] = () => 1;
  await assert.rejects(retryPayout("p1", "a1"), /open dispute/);
  assert.equal(sent, 0);
  assert.equal(did("mentorPayout.update").at(-1).data.status, "FAILED"); // left as it was
});
