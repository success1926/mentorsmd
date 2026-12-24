// Demo accounts stay apart from real ones (lib/demo.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { canMeet, isDemo, listedForDemo } from "@/lib/demo";
import { visibleMentorWhere } from "@/lib/mentor";

test("demo accounts only meet demo accounts, and only they see demo mentors", () => {
  assert.equal(isDemo("demo_student_google"), true);
  for (const id of ["cm1abc", "xdemo_1", "", null, undefined]) assert.equal(isDemo(id), false);
  assert.equal(canMeet("demo_a", "demo_b"), true);
  assert.equal(canMeet("cm1", "cm2"), true);
  assert.equal(canMeet("demo_a", "cm2"), false);
  assert.equal(canMeet("cm1", "demo_b"), false);
  assert.equal(listedForDemo("demo_a", { id: "demo_b" }), true);
  assert.equal(listedForDemo("demo_a", { id: "demo_b", safetyHoldAt: new Date() }), false);
  assert.equal(listedForDemo("cm1", { id: "demo_b" }), false);
  assert.equal(listedForDemo(null, { id: "demo_b" }), false);
  assert.ok(JSON.stringify(visibleMentorWhere(new Date())).includes('"NOT":{"id":{"startsWith":"demo_"}}'));
});
