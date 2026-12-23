import test from "node:test";
import assert from "node:assert/strict";
import { needsTwoStep } from "../lib/mfa";

test("demo logins skip the emailed code, on both sides", () => {
  for (const id of ["demo_student_2026", "demo_student_google", "demo_both_student"]) assert.equal(needsTwoStep({ id, role: "BUYER", twoFactorMethod: "EMAIL" }), false);
  for (const id of ["demo_mentor_2026", "demo_both_mentor"]) assert.equal(needsTwoStep({ id, role: "SELLER", twoFactorMethod: "EMAIL" }), false);
});

test("everyone else keeps the code", () => {
  const real = "cm0abc123def456ghi789jkl0";
  assert.equal(needsTwoStep({ id: real, role: "SELLER", twoFactorMethod: null }), true);
  assert.equal(needsTwoStep({ id: real, role: "BUYER", twoFactorMethod: "EMAIL" }), true);
  assert.equal(needsTwoStep({ id: real, role: "BUYER", twoFactorMethod: null }), false);
  assert.equal(needsTwoStep({ id: "demo_somebody_else", role: "SELLER", twoFactorMethod: null }), true);
  assert.equal(needsTwoStep({ id: "demo_mentor_2026", role: "ADMIN", twoFactorMethod: null }), true);
});
