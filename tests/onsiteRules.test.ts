// "Keep Everything on MentorsMD" (lib/onsiteRules.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as site from "../lib/onsiteRules";
import * as app from "../mobile/src/lib/rules";
import { WARNING_TEXT, checkText } from "../lib/moderation";
import { DEFAULT_LEGAL_TEXT } from "../lib/legalDefaults";

test("the website and the phone app say the same thing", () => {
  const plain = (m: object) => JSON.parse(JSON.stringify(m));
  assert.deepEqual(plain(app), plain(site));
});

test("the sign-up tick says what each side loses", () => {
  assert.match(site.RULES_AGREE.BUYER, /won’t get a refund or any credit/);
  assert.match(site.RULES_AGREE.SELLER, /forfeit my payment/);
});

test("the message warning doesn't repeat the penalty", () => {
  for (const t of Object.values(WARNING_TEXT)) assert.doesNotMatch(t, /refund|forfeit|payment for/i);
});

test("moving outside MentorsMD is warned about", () => {
  for (const t of [
    "Let's use a Google Doc for this", "I put it in google docs", "https://docs.google.com/document/d/abc", "I'll share a Google Sheet with your schools",
    "Text me at 555-010-0142", "My email is jo@example.com", "What's your number?", "Can we hop on Zoom instead?", "I made a Dropbox folder", "Can I Venmo you?",
    "https://calendar.google.com/calendar/u/0?cid=abc", "https://calendar.app.google/abc123", "Book me at https://cal.com/jordan", "calendly.com/jordan", "I'll send you a calendar invite",
    "Here's my booking link", "Can you share your calendar with me?", "find me on linkedin.com/in/jo", "+44 7911 123456", "jo.smith at gmail dot com", "jo (at) yahoo",
  ]) assert.ok(checkText(t).warnings.includes("OFF_SITE"), t);
});

test("normal messages are not", () => {
  for (const t of [
    "My interview is on Zoom next Tuesday, can we practice?", "The text you wrote in paragraph two is stronger now.", "I uploaded my old Word document to the Notebook.",
    "Put your phone number at the top of the resume.", "I scheduled a call for Friday at 5.", "My MCAT was 512 and my GPA is 3.85.", "I followed 24 patients in the clinic.",
    "I added our call to my calendar.", "The MentorsMD calendar shows Friday at 5.", "My application calendar has the AMCAS dates on it.", "I worked at Gmail support for a year.", "I logged 455 hours and 1,200 more at St. Jude.",
    "I assessed patients and assisted in class.", "Assistant professor at Mass General, magna cum laude.", "We did a finger prick glucose test.", "Dr. Dick Hancock wrote my letter.", "I am passionate about compassion.", "Scunthorpe and Essex are on my list.",
    "I got a 5* rating and an A* in biology.", "The dose was 2 * 3 mg.", "The hell of a week is over, damn good work.",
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

test("swearing is warned about and flagged, not blocked", () => {
  for (const t of ["This is fucking ridiculous", "what the fuck", "that's bullshit", "you're an asshole", "this is shit", "f**k this", "sh*t", "fuuuuck", "sh1t", "wtf", "you dumbass", "stop bitching"]) {
    const r = checkText(t);
    assert.equal(r.blocked, null, t);
    assert.ok(r.warnings.includes("LANGUAGE"), t);
    assert.ok(r.findings.some((f) => f.kind === "LANGUAGE"), t);
  }
});
