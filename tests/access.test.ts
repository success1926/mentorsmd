// Who gets where: addresses that must stay on this site, shared Notebook files while a student is paused or someone is
// on a safety hold, and the word check on what's newly added to a shared file. A stand-in for the database (as in
// pausedAndHeld.test.ts), so no database and no network.
import { before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { safeNext, sitePath } from "@/lib/sessionRules";

let answers: Record<string, (args: any) => any> = {};
let flags: any[] = [];
const model = (name: string) => new Proxy({}, { get: (_t, method: string) => async (args: any) => answers[`${name}.${method}`]?.(args) ?? (method === "findMany" ? [] : method === "count" ? 0 : null) });
const db: any = new Proxy({}, { get: (_t, key: string) => (key === "then" ? undefined : model(key)) });
before(() => {
  for (const k of ["RESEND_API_KEY", "GOOGLE_SAFE_BROWSING_KEY"]) delete process.env[k];
  (globalThis as any).prisma = db;
});
beforeEach(() => {
  flags = [];
  answers = {
    "flag.findFirst": ({ where }) => flags.find((f) => f.dedupeKey === where.dedupeKey) ?? null,
    "flag.create": ({ data }) => { flags.push(data); return { id: `f${flags.length}`, ...data }; },
    "conversation.findFirst": () => ({ id: "c1" }),
    "order.findMany": () => [{ sellerId: "m1" }],
  };
});

test("a link can only send people to a page on this site", () => {
  const bad = ["", null, undefined, "x", "https://evil.example", "//evil.example", "/\\evil.example", "/\t/evil.example", "/\n/evil.example", "/\r\\evil.example", "/a\\b", "/.//evil.example", "/a/..//evil.example", "javascript:alert(1)", " /a"];
  for (const v of bad) assert.equal(sitePath(v, "/home"), "/home", JSON.stringify(v));
  for (const v of ["/", "/mentors/abc?offer=o1&x=a%20b#reviews", "/dashboard/availability#calendar", "/dashboard/notebook/abc", "/orders/1?next=/a//b", "/leaving?url=https%3A%2F%2Faamc.org"]) {
    assert.equal(sitePath(v), v);
    assert.equal(new URL(sitePath(v), "https://www.mentorsmd.com").origin, "https://www.mentorsmd.com");
  }
  for (const v of ["/two-step?next=/a", "/admin/verify", "/x/../two-step", "/\t/evil.example"]) assert.equal(safeNext(v, "/dashboard"), "/dashboard");
  assert.equal(safeNext("/receipts/1#x", "/dashboard"), "/receipts/1#x");
});

const doc = (minorStatus: string | null, x: object = {}) => ({
  id: "d1", title: "School List", type: "SHEET", planKey: null, planMentorId: null, status: "DRAFTING", studentId: "s1",
  student: { id: "s1", name: "Sam", minorStatus }, shares: [{ mentorId: "m1", mentor: { id: "m1", name: "Mia" } }], ...x,
});
const STUDENT = { id: "s1", role: "BUYER" }, MENTOR = { id: "m1", role: "SELLER" };

test("a mentor can't open a paused student's shared file, and is told why", async () => {
  const { docForUser, noFile } = await import("@/lib/writing");
  const { MINOR_PAUSED } = await import("@/lib/gate");
  for (const status of ["PENDING", "WITHDRAWN"]) {
    answers["writingDoc.findFirst"] = () => doc(status);
    assert.equal(await docForUser("d1", MENTOR), null);
    const r = await noFile("d1", MENTOR);
    assert.equal(r.status, 403);
    assert.equal((await r.json()).error, MINOR_PAUSED);
    // Someone it isn't shared with learns nothing.
    assert.equal((await noFile("d1", { id: "m2", role: "SELLER" })).status, 404);
    // The student and our team still read it.
    assert.equal((await docForUser("d1", STUDENT))?.viewer, "student");
    assert.equal((await docForUser("d1", { id: "a1", role: "ADMIN" }, true))?.viewer, "admin");
  }
  for (const status of [null, "CONSENTED"]) {
    answers["writingDoc.findFirst"] = () => doc(status);
    assert.equal((await docForUser("d1", MENTOR))?.canEdit, true);
  }
});

test("a paused student, or anyone on a safety hold, can't save into a shared file but can into their own", async () => {
  const { docForUser, saveBlock, sharedNow } = await import("@/lib/writing");
  const tryIt = async (who: typeof STUDENT, d: ReturnType<typeof doc>, held = false) => {
    answers["writingDoc.findFirst"] = () => d;
    answers["user.findUnique"] = () => ({ safetyHoldAt: held ? new Date() : null });
    return saveBlock((await docForUser("d1", who))!, who.id, await sharedNow(d));
  };
  assert.match((await tryIt(STUDENT, doc("PENDING")))!, /consent/);
  assert.match((await tryIt(STUDENT, doc(null), true))!, /reviews it/);
  assert.match((await tryIt(MENTOR, doc(null), true))!, /reviews it/);
  // "another window" or "reload" would make the page think two people saved at once (editor/liveDoc.ts).
  assert.doesNotMatch((await tryIt(STUDENT, doc("PENDING")))! + (await tryIt(STUDENT, doc(null), true)), /another window|reload/i);
  assert.equal(await tryIt(STUDENT, doc("PENDING", { shares: [] })), null);
  assert.equal(await tryIt(STUDENT, doc(null, { shares: [] }), true), null);
  assert.equal(await tryIt(STUDENT, doc("CONSENTED")), null);
  assert.equal(await tryIt(MENTOR, doc(null)), null);
  // The package ended: nobody can open it any more, so it's private again.
  answers["order.findMany"] = () => [];
  assert.equal(await tryIt(STUDENT, doc("PENDING")), null);
});

const html = (...p: string[]) => ({ html: p.map((x) => `<p>${x}</p>`).join("") });
const grid = (...rows: string[][]) => ({ sheet: { cols: rows[0]!.map(() => ""), rows } });

test("only newly added words are checked", async () => {
  const { addedFindings, addedText } = await import("@/lib/writingCheck");
  assert.equal(addedText(html("one", "two"), html("one", "two", "three")), "three");
  assert.equal(addedFindings(html("Text me at 555-123-4567"), html("Text me at 555-123-4567", "Thanks!")).findings.length, 0);
  // Editing the same paragraph doesn't bring its old number up again; a new one in it counts.
  assert.equal(addedFindings(html("Call 555-123-4567"), html("Call 555-123-4567 soon")).findings.length, 0);
  assert.deepEqual(addedFindings(html("Call 555-123-4567"), html("Call 555-123-4567 or 555-987-6543")).findings.map((f) => f.matches), [["555-987-6543"]]);
  assert.equal(addedFindings(html("pay me on venmo"), html("")).findings.length, 0);
  assert.equal(addedFindings(html("a"), { html: '<p>a</p><p><a href="https://bit.ly/x">my notes</a></p>' }).findings[0]?.kind, "LINK");
  assert.match(addedFindings(html(""), html("i will hurt you")).findings[0]!.reason, /Threat/);
  // Sheets: a cell, and numbers side by side that aren't a phone number.
  assert.equal(addedFindings(grid(["a", ""]), grid(["a", "me@example.com"])).findings[0]?.kind, "OFF_SITE");
  assert.equal(addedFindings(grid(["", "", ""]), grid(["512", "514", "2026"])).findings.length, 0);
});

test("a shared file is flagged once while someone types, a private one or an essay never", async () => {
  const { flagAdded } = await import("@/lib/writingCheck");
  const save = (d: ReturnType<typeof doc>, by: string, mentors: string[], to: string) => flagAdded(d, by, mentors, grid([""]), grid([to]));
  await save(doc(null), "s1", [], "me@example.com");
  await save(doc(null, { type: "ESSAY" }), "s1", ["m1"], "me@example.com");
  await save(doc(null, { type: "DOC" }), "s1", ["m1"], "me@example.com");
  assert.equal(flags.length, 0);
  for (const to of ["me@example.co", "me@example.com", "me@example.com thanks"]) await save(doc(null), "m1", ["m1"], to);
  assert.equal(flags.length, 1);
  assert.equal(flags[0].subjectUserId, "m1");
  assert.equal(flags[0].conversationId, "c1");
  await save(doc(null), "s1", ["m1"], "me@example.com"); // the other person: their own flag
  await flagAdded(doc(null, { type: "DOC", planKey: "NOTES", planMentorId: "m1", id: "d2" }), "m1", ["m1"], html(""), html("Venmo me"));
  assert.equal(flags.length, 3);
});
