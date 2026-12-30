// The Notebook's rules: what is kept from an essay (lib/notebook/clean.ts), what a package is for and the files it
// starts (lib/notebook/plan.ts), and the shared "send JSON" helper.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanHtml } from "@/lib/notebook/clean";
import { cleanPlan, PLAN_KEYS, PLAN_NOTE_MAX, planFiles, planProblem, STARTERS, notesStarter } from "@/lib/notebook/plan";
import { cleanSheet, NB_SHEET_MAX } from "@/lib/notebook/sheet";
import { htmlToText, mentorCanEdit } from "@/lib/writingRules";
import { CANT_CONNECT, postJson } from "@/lib/postJson";

// Cleaning twice must change nothing the second time.
function clean(html: string) {
  const once = cleanHtml(html);
  assert.equal(cleanHtml(once), once);
  return once;
}

test("essays written before the Notebook come back unchanged", () => {
  for (const html of ["<p>one</p><p>two</p>", "<p>a <b>b</b> <i>c</i> <u>d</u> <s>e</s></p>", "<p>a</p><ul><li>b</li></ul><p>c</p>", "<ol><li>one<ul><li>two</li></ul></li></ol>", ""]) assert.equal(htmlToText(clean(html)), htmlToText(html));
  assert.match(clean("<p>a <b>b</b> <i>c</i> <u>d</u> <s>e</s></p>"), /<(b|strong)>b<.*<(i|em)>c<.*<u>d<.*<(s|strike|del)>e</);
});

test("nothing that can run is ever kept", () => {
  for (const html of [
    `<p onclick="alert(1)" style="background:url(javascript:alert(1))">a</p>`,
    `<script>alert(1)</script><style>p{}</style><p>a</p><iframe src="x"></iframe>`,
    `<img src=x onerror=alert(1)><a href="javascript:x()">b</a>`,
    `<svg/onload=alert(1)><math><mi//xlink:href="data:x,<script>alert(1)</script>">`,
  ]) assert.doesNotMatch(clean(html), /<(script|style|iframe|svg|math)|\son\w+\s*=|javascript:/i, html);
});

test("a plan keeps only real services, once each, and a short note", () => {
  assert.deepEqual(cleanPlan({ services: ["MCAT", "MCAT", "<b>", 4, "PERSONAL_STATEMENT"], note: "  hi  " }), { services: ["PERSONAL_STATEMENT", "MCAT"], note: "hi" });
  for (const bad of [null, "x", 4, [], {}, { services: "MCAT", note: 9 }]) assert.deepEqual(cleanPlan(bad), { services: [], note: null });
  assert.equal(cleanPlan({ note: "a".repeat(5000) }).note!.length, PLAN_NOTE_MAX);
});

test("a purchase needs at least one thing to work on, and Something Else needs words", () => {
  assert.ok(planProblem({ services: [], note: "x" }));
  assert.ok(planProblem({ services: ["OTHER"], note: null }));
  assert.equal(planProblem({ services: ["OTHER"], note: "Letters" }), null);
  assert.equal(planProblem({ services: ["MCAT"], note: null }), null);
});

test("every service starts files that save exactly as made", () => {
  const keys = PLAN_KEYS.flatMap((k) => STARTERS[k].map((s) => s.key));
  assert.equal(new Set(keys).size, keys.length);
  for (const k of PLAN_KEYS) for (const s of STARTERS[k]) {
    if (s.type === "SHEET") assert.deepEqual(cleanSheet(s.sheet, NB_SHEET_MAX), s.sheet, s.key);
    else assert.equal(htmlToText(cleanHtml(s.html || "")), htmlToText(s.html || ""), s.key);
  }
  assert.deepEqual(planFiles(["PERSONAL_STATEMENT"], "Jordan").map((f) => f.title), ["Notes With Jordan", "Personal Statement"]);
});

test("what the student wrote is only ever words in the notes", () => {
  const html = notesStarter("Jordan", ["MCAT"], "<script>x</script>\nsecond").html!;
  assert.ok(!html.includes("<script"));
  assert.match(htmlToText(html), /<script>x<\/script>[\s\S]*second/);
});

test("postJson passes on the server's own error and never throws", async () => {
  const g = globalThis as any;
  const realFetch = g.fetch;
  try {
    g.fetch = async () => new Response(JSON.stringify({ error: "That time was just taken." }), { status: 409 });
    assert.deepEqual(await postJson("/x", { a: 1 }), { ok: false, status: 409, data: { error: "That time was just taken." } });
    g.fetch = async () => new Response("<html>", { status: 502 });
    assert.deepEqual(await postJson("/x"), { ok: false, status: 502, data: {} });
    g.fetch = async () => { throw new TypeError("Failed to fetch"); };
    assert.deepEqual(await postJson("/x"), { ok: false, status: 0, data: { error: CANT_CONNECT } });
  } finally {
    g.fetch = realFetch;
  }
});

test("a mentor only edits sheets and the notes made for them", () => {
  const f = (type: string, planKey: string | null = null, planMentorId: string | null = null) => ({ type, planKey, planMentorId });
  assert.equal(mentorCanEdit(f("ESSAY"), "m1"), false);
  assert.equal(mentorCanEdit(f("ESSAY", "PERSONAL_STATEMENT", "m1"), "m1"), false);
  assert.equal(mentorCanEdit(f("DOC"), "m1"), false);
  assert.equal(mentorCanEdit(f("DOC", "TRADITIONAL_INTERVIEW", "m1"), "m1"), false);
  assert.equal(mentorCanEdit(f("DOC", "NOTES", "m2"), "m1"), false);
  assert.equal(mentorCanEdit(f("DOC", "NOTES", "m1"), "m1"), true);
  assert.equal(mentorCanEdit(f("SHEET"), "m1"), true);
});
