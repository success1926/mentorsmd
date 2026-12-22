// Small rules behind Admin and the mentor area: who can be invited again,
// what a lead's school line says, open disputes and the next payout day.
// Run:  npm test        (no database, no network)
import { test } from "node:test";
import assert from "node:assert/strict";
import { applicationSchool, canInviteAgain } from "@/lib/applicationRules";
import { isDisputeOpen } from "@/lib/disputeOpen";
import { nextPayoutDayFor } from "@/lib/payoutRules";
import { titleCase } from "@/lib/titleCase";

test("a lead's school line leaves out what they didn't give", () => {
  const line = (trainingStage: string, undergradSchool: string | null, medicalSchool: string | null) => applicationSchool({ trainingStage, undergradSchool, medicalSchool });
  assert.equal(line("GAP_YEAR", null, "UCSF"), "Gap year, UCSF");
  assert.equal(line("GAP_YEAR", null, null), "Gap year");
  assert.equal(line("UNDERGRAD", null, null), "Undergrad (BS/MD)");
  assert.equal(line("UNDERGRAD", "Rice", "Baylor"), "Undergrad at Rice (BS/MD), Baylor");
  assert.doesNotMatch(line("OTHER", "  ", null), /null|undefined|, *$/);
});

test("an applicant can be invited again only once their invite is gone or ran out", () => {
  const now = Date.parse("2030-01-10T00:00:00Z");
  const invited = { status: "INVITED" };
  assert.equal(canInviteAgain(invited, null, now), true); // cancelled invites are deleted
  assert.equal(canInviteAgain(invited, { status: "PENDING", expiresAt: "2030-01-09T00:00:00Z" }, now), true);
  assert.equal(canInviteAgain(invited, { status: "PENDING", expiresAt: "2030-01-11T00:00:00Z" }, now), false);
  assert.equal(canInviteAgain(invited, { status: "REDEEMED", expiresAt: "2030-01-09T00:00:00Z" }, now), false);
  assert.equal(canInviteAgain({ status: "PENDING" }, null, now), false);
});

test("a dispute is open until it's decided", () => {
  assert.equal(isDisputeOpen({ disputed: true, disputeResolvedAt: null, status: "COMPLETED" }), true);
  assert.equal(isDisputeOpen({ disputed: true, disputeResolvedAt: new Date(), status: "COMPLETED" }), false);
  assert.equal(isDisputeOpen({ disputed: true, status: "REFUNDED" }), false);
  assert.equal(isDisputeOpen({ disputed: false, status: "IN_ESCROW" }), false);
});

test("after the 24th's payout went out, the next one is next month's", () => {
  const the24th = new Date("2030-12-24T20:00:00Z");
  assert.equal(nextPayoutDayFor([], the24th), "2030-12-24");
  assert.equal(nextPayoutDayFor([{ period: "2030-11", status: "PAID" }], the24th), "2030-12-24");
  assert.equal(nextPayoutDayFor([{ period: "2030-12", status: "PAID" }], the24th), "2031-01-24");
  assert.equal(nextPayoutDayFor([{ period: "2030-12", status: "FAILED" }], the24th), "2030-12-24");
  assert.equal(nextPayoutDayFor([{ period: "2030-10", status: "PAID" }], new Date("2030-10-24T20:00:00Z")), "2030-11-24");
});

test("email and section names read as titles", () => {
  assert.equal(titleCase("Reminder to finish the profile"), "Reminder to Finish the Profile");
});
