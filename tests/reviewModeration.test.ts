// Remove Review and Put Back (lib/reviewModeration.ts), with a stand-in for the database: a removal needs a reason, happens
// once, closes only the open reports about that review, and is written to the action log.
import { before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { REVIEW_REPORT_PREFIX, REVIEW_REPORT_REASONS } from "@/lib/reportReasons";

let review: any;
let flags: any[];
let log: any[];
const db: any = {
  review: {
    findUnique: async ({ where }: any) => (where.id === review.id ? { ...review, buyer: { name: "Maya Lin" }, seller: { name: "Dana Cole" } } : null),
    updateMany: async ({ where, data }: any) => {
      if (where.id !== review.id || (where.removedAt === null) !== (review.removedAt === null)) return { count: 0 };
      Object.assign(review, data);
      return { count: 1 };
    },
  },
  flag: {
    updateMany: async ({ where, data }: any) => {
      const hit = flags.filter((f) => f.orderId === where.orderId && f.kind === where.kind && f.status === where.status && f.reason.startsWith(where.reason.startsWith));
      hit.forEach((f) => Object.assign(f, data));
      return { count: hit.length };
    },
  },
  adminAction: { create: async ({ data }: any) => void log.push(data) },
};
let mod: typeof import("@/lib/reviewModeration");
before(async () => {
  (globalThis as any).prisma = db;
  // revalidateTag only works inside a page request; the saved public pages aren't part of this test.
  const { mock } = await import("node:test");
  const cache = require("next/cache");
  mock.method(cache, "revalidateTag", () => {});
  mod = await import("@/lib/reviewModeration");
});
beforeEach(() => {
  review = { id: "r1", rating: 1, comment: "Bad words", orderId: "o1", buyerId: "s1", removedAt: null };
  flags = [
    { orderId: "o1", kind: "REPORT", status: "OPEN", reason: `${REVIEW_REPORT_PREFIX}Spam` },
    { orderId: "o1", kind: "REPORT", status: "OPEN", reason: "Reported: Spam" },
    { orderId: "o1", kind: "DISPUTE", status: "OPEN", reason: "Dispute" },
    { orderId: "o2", kind: "REPORT", status: "OPEN", reason: `${REVIEW_REPORT_PREFIX}Spam` },
  ];
  log = [];
});

test("removing a review needs a reason", async () => {
  assert.equal((await mod.removeReview("r1", "a1", "  ") as any).status, 400);
  assert.equal(review.removedAt, null);
});

test("removing hides it, closes only its own open reports and is logged", async () => {
  assert.deepEqual(await mod.removeReview("r1", "a1", "Hateful language"), { ok: true });
  assert.ok(review.removedAt instanceof Date);
  assert.equal(review.removedReason, "Hateful language");
  assert.equal(review.comment, "Bad words");
  assert.deepEqual(flags.map((f) => f.status), ["DISMISSED", "OPEN", "OPEN", "OPEN"]);
  assert.equal(log[0].action, "REVIEW_REMOVED");
  assert.equal(log[0].details.reason, "Hateful language");
  assert.equal((await mod.removeReview("r1", "a1", "Again") as any).status, 409);
  assert.equal(log.length, 1);
});

test("putting it back clears the removal, once", async () => {
  assert.equal((await mod.restoreReview("r1", "a1") as any).status, 409);
  await mod.removeReview("r1", "a1", "Mistake");
  assert.deepEqual(await mod.restoreReview("r1", "a1"), { ok: true });
  assert.equal(review.removedAt, null);
  assert.equal(review.removedReason, null);
  assert.equal(log[1].action, "REVIEW_RESTORED");
});

test("an unknown review is not found", async () => {
  assert.equal((await mod.removeReview("nope", "a1", "x") as any).status, 404);
  assert.equal((await mod.restoreReview("nope", "a1") as any).status, 404);
});

test("the website and the phone app offer the same reasons", () => {
  assert.deepEqual(REVIEW_REPORT_REASONS.map((r) => r.value), ["HARASSMENT", "INAPPROPRIATE", "SCAM", "SPAM", "OTHER"]);
});
