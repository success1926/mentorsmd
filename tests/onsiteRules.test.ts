// "Keep Everything on MentorsMD" (lib/onsiteRules.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as site from "../lib/onsiteRules";
import * as app from "../mobile/src/lib/rules";
import { checkText } from "../lib/moderation";
import { DEFAULT_LEGAL_TEXT } from "../lib/legalDefaults";

test("the website and the phone app say the same thing", () => {
  const plain = (m: object) => JSON.parse(JSON.stringify(m));
  assert.deepEqual(plain(app), plain(site));
  for (const role of ["BUYER", "SELLER"]) assert.equal(app.offSiteWarning(role), site.offSiteWarning(role));
  assert.equal(app.checkoutTick("Jordan"), site.checkoutTick("Jordan"));
});

test("each side reads its own penalty", () => {
  assert.match(site.offSiteWarning("SELLER"), /forfeit your payment for this package/);
  assert.match(site.offSiteWarning("BUYER"), /won’t get a refund or any credit/);
});

test("moving outside MentorsMD is warned about", () => {
  for (const t of [
    "Let's use a Google Doc for this", "I put it in google docs", "https://docs.google.com/document/d/abc", "I'll share a Google Sheet with your schools",
    "Text me at 555-010-0142", "My email is jo@example.com", "What's your number?", "Can we hop on Zoom instead?", "I made a Dropbox folder", "Can I Venmo you?",
  ]) assert.ok(checkText(t).warnings.includes("OFF_SITE"), t);
});

test("normal messages are not", () => {
  for (const t of [
    "My interview is on Zoom next Tuesday, can we practice?", "The text you wrote in paragraph two is stronger now.", "I uploaded my old Word document to the Notebook.",
    "Put your phone number at the top of the resume.", "I scheduled a call for Friday at 5.", "My MCAT was 512 and my GPA is 3.85.", "I followed 24 patients in the clinic.",
  ]) assert.deepEqual(checkText(t).warnings, [], t);
});

test("the agreements carry the rules", () => {
  const terms = DEFAULT_LEGAL_TEXT.TERMS!.body, mentor = DEFAULT_LEGAL_TEXT.MENTOR_AGREEMENT!.body, parent = DEFAULT_LEGAL_TEXT.PARENTAL_CONSENT!.body;
  assert.deepEqual([...terms.matchAll(/^## (\d+)\. /gm)].map((m) => Number(m[1])), Array.from({ length: 20 }, (_, i) => i + 1));
  assert.match(terms, /will not receive a refund or any MentorsMD credit for the affected order, except where the law requires it/);
  for (const t of [terms, mentor]) {
    assert.match(t, /forfeits their payment for the affected package/);
    assert.match(t, /pay from other students isn't affected/);
    assert.match(t, /will be removed from MentorsMD/);
  }
  assert.match(parent, /no refund or credit will be given, except where the law requires it/);
});
