// What the last check before launch fixed (Dec 31).
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkText } from "../lib/moderation";
import { fmtDayShort } from "../lib/format";
import { findMatch, readPattern } from "../lib/notebook/regex";
import { parseIcalBusy } from "../lib/icalBusy";

test("kind or medical messages aren't stopped as threats or flagged", () => {
  for (const t of ["Don't kill yourself over one secondary!", "please do not kill yourself with 20 schools", "You beat you up too much about the MCAT", "I cultured my cells for two weeks", "my cell biology grade", "The mitochondria in my cell line", "a big part of my essay"]) {
    const r = checkText(t);
    assert.equal(r.blocked, null, t);
    assert.deepEqual(r.findings, [], t);
  }
});

test("real threats are still stopped", () => {
  for (const t of ["kill yourself", "go kill yourself", "you should k1ll yourself", "I'll beat you up", "kys"]) assert.ok(checkText(t).blocked, t);
});

test("other ways to take things off MentorsMD are noticed", () => {
  for (const t of ["add me on insta", "ig: jane.doe", "IG @jane_doe", "what's my ig", "send it on venm0", "ca$h app works", "join meet.jit.si/abc", "my cell number", "my cell is 5"]) assert.ok(checkText(t).warnings.includes("OFF_SITE"), t);
  for (const t of ["big: yes", "digital health", "an instant reply", "installing a splint"]) assert.deepEqual(checkText(t).warnings, [], t);
});

test("the year shows by the day in the zone asked for", () => {
  const y = new Date().getUTCFullYear();
  assert.doesNotMatch(fmtDayShort(new Date(Date.UTC(y, 0, 1)), { timeZone: "UTC" }), new RegExp(String(y)));
  // New Year's Day in UTC is still Dec 31, and usually last year, in New York.
  const ny = (d: Date) => d.toLocaleDateString("en-US", { timeZone: "America/New_York", year: "numeric" });
  const newYear = new Date(Date.UTC(y, 0, 1));
  assert.equal(/\d{4}$/.test(fmtDayShort(newYear, { timeZone: "America/New_York" })), ny(newYear) !== ny(new Date()));
});

test("a find pattern that repeats nothing a billion times doesn't freeze the page", () => {
  const t = Date.now();
  findMatch(readPattern("(){999999999}a"), ["b", "a"], 0, () => {});
  assert.ok(Date.now() - t < 500);
  assert.equal(findMatch(readPattern("a{3}"), [..."baaa"], 0, () => {})?.at, 1);
});

test("long and repeating calendar events keep the time busy", () => {
  const ical = (body: string) => `BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\n${body}\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`;
  const from = Date.UTC(2027, 2, 15), to = Date.UTC(2027, 2, 16);
  // Away for 8 weeks.
  assert.equal(parseIcalBusy(ical("DTSTART;VALUE=DATE:20270201\r\nDTEND;VALUE=DATE:20270401"), "America/New_York", from, to).length, 1);
  // Ten days, every four weeks, since last year.
  const every = parseIcalBusy(ical("DTSTART:20261123T150000Z\r\nDTEND:20261203T150000Z\r\nRRULE:FREQ=WEEKLY;INTERVAL=4"), "UTC", from, to);
  assert.equal(every.length, 1);
});
