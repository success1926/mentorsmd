// The sheets' safety limits: patterns that would hang, text that grows without end, and nothing typed ever dropped.
import { test } from "node:test";
import assert from "node:assert/strict";
import { asker, computeTabs, rangeOk, tidyFormula } from "@/lib/notebook/formulas";
import { findMatch, readPattern, swapMatches } from "@/lib/notebook/regex";
import { cleanSheet, NB_SHEET_MAX, sheetProblem, toSheet } from "@/lib/notebook/sheet";

const timed = (f: () => void) => { const t = performance.now(); f(); return performance.now() - t; };
const calc = (f: string, ...more: string[]) => computeTabs([{ m: [[f, ...more]] }])[0]!.v[0]![0];

test("patterns match what JavaScript's own would", () => {
  const texts = ["", "a", "aaab", "Dr. Lee 2026-01-05", "x@y.com, z@w.org", "a\nb", "aXbXc", "café 12", "((a))", "ab12cd"];
  const pats = ["a", "a*", "a+b", "(a|b)+", "\\d+", "(\\d{4})-(\\d\\d)", "[^,\\s]+@\\w+\\.(com|org)", "^a", "b$", "\\bLee\\b", "a??b", "x{0,2}b", "(a)(b)?", "[a-c]{2,}", ".+", ".*?X", "(?:ab|a)(?:12)?", "", "\\(+", "[\\]a]"];
  for (const p of pats) for (const t of texts) {
    const real = new RegExp(p, "u").exec(t), mine = findMatch(readPattern(p), Array.from(t), 0, () => {});
    assert.deepEqual(mine && mine.parts, real && [...real], `${p} on ${JSON.stringify(t)}`);
    assert.equal(swapMatches(readPattern(p), t, "[$0]", () => {}), t.replace(new RegExp(p, "gu"), "[$&]"), `swap ${p} on ${JSON.stringify(t)}`);
  }
  for (const p of ["(", "a)", "[a", "*a", "(?=a)", "(a)\\1", "a{5,2}", "((((a{99}){99}){99}))"]) assert.throws(() => readPattern(p), p);
});

test("a pattern that used to run for minutes is quick", () => {
  const t = `${"a".repeat(4000)}!`;
  assert.ok(timed(() => assert.equal(calc('=REGEXMATCH(B1,"(a+)+$")', t), "FALSE")) < 3000);
  assert.ok(timed(() => assert.equal(calc('=REGEXMATCH(B1,"(a|aa)+$")', t), "FALSE")) < 3000);
});

test("text can't double itself for ever, and one sheet has one limit", () => {
  const m = [["x".repeat(1000)], ...Array.from({ length: 60 }, (_, r) => [`=A${r + 1}&A${r + 1}`])];
  let v: string[][] = [];
  assert.ok(timed(() => { v = computeTabs([{ m }])[0]!.v; }) < 3000);
  assert.ok(v.at(-1)![0]!.startsWith("#"));
  assert.ok(v.every((r) => r[0]!.length <= 50000));
  const heavy = Array.from({ length: 3000 }, () => ['=REPT("abcdefghij",5000)']);
  assert.ok(timed(() => computeTabs([{ m: heavy }])) < 5000);
});

test("a name is only ever a range of cells", () => {
  assert.equal(rangeOk("Main!B2:B3"), true);
  assert.equal(rangeOk("A1"), true);
  assert.equal(rangeOk("A1+1"), false);
  assert.equal(rangeOk("SUM(A1:A2)"), false);
  assert.equal(rangeOk("Other"), false);
});

test("custom rules on many cells stay quick and right", () => {
  const v = Array.from({ length: 1000 }, (_, r) => Array.from({ length: 20 }, (_x, c) => String(r * c)));
  const ask = asker([{ v }]);
  assert.equal(ask("=A1=0", 0, 0, 0), "TRUE");
  assert.equal(ask("=ROW()=3", 0, 2, 0), "TRUE");
  assert.equal(ask("=ROW()=3", 0, 3, 0), "FALSE");
  assert.ok(timed(() => { for (let r = 0; r < 1000; r++) for (let c = 0; c < 20; c++) ask(`=COUNTIF($A$1:$T$1000,B${r + 1})>1`, 0, r, c); }) < 8000);
});

test("curly quotes from a phone work, but not inside words", () => {
  assert.equal(tidyFormula("=IF(A1=“x”,1,2)"), '=IF(A1="x",1,2)');
  assert.equal(tidyFormula('="say “hi”"'), '="say “hi”"');
});

test("words that start with = are kept when saved", () => {
  const typed = "=> Dr. Lee’s lab § 4";
  const g = cleanSheet({ cols: ["a"], rows: [["x"]], fmt: { e: 2, f: { "1:0": [typed, "x"] } } }, NB_SHEET_MAX);
  assert.equal(toSheet(g).m[1]![0], `'${typed}`);
  assert.equal(g.rows[0]![0], typed);
});

test("a sheet that's too big is refused, not cut", () => {
  assert.equal(sheetProblem({ cols: ["a"], rows: [["b"]] }), null);
  assert.match(sheetProblem({ cols: ["a"], rows: Array.from({ length: 900 }, () => ["x".repeat(5000)]) })!, /too big/);
  assert.match(sheetProblem({ cols: ["a"], rows: [], fmt: { f: Object.fromEntries(Array.from({ length: 20001 }, (_, i) => [`${i}:0`, ["=1", "1"]])) } })!, /20,000 formulas/);
});
