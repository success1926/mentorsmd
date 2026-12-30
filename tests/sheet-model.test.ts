// What a sheet keeps (Dec 29): opening and saving, old sheets, the phone app's saves, and adding, removing and moving lines.
// Run: npx tsx tests/sheet-model.ts
import * as S from "@/lib/notebook/sheet";
let ok = 0, bad = 0;
const eq = (name: string, got: unknown, want: unknown) => { const a = JSON.stringify(got), b = JSON.stringify(want); if (a === b) ok++; else { bad++; console.log(`FAIL ${name}\n  got  ${a}\n  want ${b}`); } };
const M = S.NB_SHEET_MAX;
const sh = (m: string[][], x?: Partial<S.Sh>): S.Sh => ({ m, c: {}, w: {}, h: {}, o: [], ...x });
const save = (g: unknown, prev?: S.SheetData) => S.saveSheet(JSON.parse(JSON.stringify(g)), M, prev);

// An old sheet, as the earlier editor saved it, opens and saves as it was.
const old = { cols: ["Name", "Hours"], rows: [["A", "2"], ["B", "3"], ["Total", "5"]], fmt: { c: { "1:0": { b: 1, tc: "red", bg: "yellow" } }, f: { "3:1": ["=SUM(B2:B3)", "5"] }, w: { "0": 200 }, n: 3 } } as S.SheetData;
eq("old opens", S.toSheet(old).m[3], ["Total", "=SUM(B2:B3)"]);
eq("old is legacy", [S.boldTop(S.toSheet(old).x), S.freezeOf(S.toSheet(old).x)], [true, [1, 0]]);
eq("old saves the same", S.sameSheet(save(S.fromBook(S.toBook(old))), save(old)), true);
eq("no editor mark kept", save(S.fromBook(S.toBook(old))).fmt!.e, undefined);
eq("plain stays plain", save({ cols: ["a"], rows: [["b"]] }), { cols: ["a"], rows: [["b"]] });

// Everything new comes back.
const rich: S.Book = { nr: { Hours: "Main!B2:B3" }, tabs: [
  sh([["Name", "Hours", ""], ["A", "2", "=SUM(Hours)"], ["B", "3", "='My Tab'!A1*2"], ["", "", ""]], { name: "Main", c: { "0:0": { b: 1, bg: "#112233", ff: "georgia", fs: 14, bd: "tb", bs: 2, bc: "#ff0000", ln: "https://admitmd.com/", nt: "A note", va: "m" }, "1:1": { vr: 0, nf: "k", np: "0.0" }, "2:1": { dd: 0 } }, o: [["3", "4"]], x: { z: [1, 1], g: [[3, 0, 3, 2]], hr: [2], hc: [1], fl: { r: 0, c1: 0, c2: 1, h: { "0": { v: ["B"] } } }, cf: [{ b: [1, 1, 2, 1], op: "gt", a: "2", f: { bg: "#ffcccc" } }, { b: [1, 1, 2, 1], op: "scale", cs: ["#ffffff", "#00ff00"] }], vr: [{ op: "num", no: 1 }], ch: [{ k: "col", b: [0, 0, 2, 1], x: 10, y: 10, w: 400, h: 300 }], gl: 0, tab: "#00aa00" } }),
  sh([["21", ""], ["=SEQUENCE(3)", ""], ["", ""], ["", ""]], { name: "My Tab", x: { z: [0, 0] } }),
] };
const g1 = save(S.fromBook(rich)), b1 = S.toBook(g1);
eq("values", [g1.rows[0]![2], g1.rows[1]![2]], ["5", "42"]);
const sorted = (o: object) => JSON.stringify(o, (_, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v));
eq("looks", sorted(b1.tabs[0]!.c), sorted(rich.tabs[0]!.c));
eq("extras", b1.tabs[0]!.x && Object.keys(b1.tabs[0]!.x).sort(), Object.keys(rich.tabs[0]!.x!).sort());
eq("names", b1.nr, rich.nr);
eq("spill saved", g1.more![0]!.rows.map((r) => r[0]), ["1", "2", "3"]);
eq("spill opens as one formula", b1.tabs[1]!.m.map((r) => r[0]), ["21", "=SEQUENCE(3)", "", ""]);
eq("saving twice is the same", S.sameSheet(save(S.fromBook(b1)), g1), true);
eq("tabs", S.tabsOf(g1).map((t) => t.name), ["Main", "My Tab"]);

// The phone app only knows the first tab's words: a cell changed there keeps everything else.
const { more: _m, nr: _n, ...first } = g1, phone = { cols: first.cols, rows: first.rows.map((r, i) => (i ? r : ["A", "9", r[2]!])), fmt: { c: first.fmt!.c, f: first.fmt!.f, o: first.fmt!.o, n: 3 } };
const g2 = save(phone, g1);
eq("phone: value and total", [g2.rows[0]![1], g2.rows[0]![2]], ["9", "12"]);
eq("phone: tabs kept", S.tabsOf(g2).map((t) => t.name), ["Main", "My Tab"]);
eq("phone: extras kept", [g2.fmt!.g, g2.fmt!.z, g2.nr], [g1.fmt!.g, g1.fmt!.z, g1.nr]);
const g3 = save({ ...first, rows: first.rows.slice(1), fmt: { ...first.fmt, n: 3 } }, g1);
eq("phone: a row taken out moves the merge", g3.fmt!.g, [[2, 0, 2, 2]]);

// Lines: other tabs' formulas, names, merges and rules follow.
const ins = S.follow(rich, 1, S.insertRows(rich.tabs[1]!, 0, 2), [{ axis: "r", at: 0, n: 2 }]);
eq("insert follows across tabs", ins.tabs[0]!.m[2]![2], "='My Tab'!A3*2");
const del = S.follow(rich, 0, S.deleteCols(rich.tabs[0]!, 0, 1), [{ axis: "c", at: 0, n: -1 }]);
eq("names follow", del.nr, { Hours: "Main!A2:A3" });
eq("merge narrower", del.tabs[0]!.x!.g, [[3, 0, 3, 1]]);
eq("filter column gone", del.tabs[0]!.x!.fl!.h, {});
eq("rename follows", S.renameTab(rich, 1, "Other").tabs[0]!.m[2]![2], "=Other!A1*2");
eq("rows move the rule", S.moveRows(rich.tabs[0]!, 0, 1, 4).x!.g, [[2, 0, 2, 2]]);

// Sorting: one block only, several columns, blanks last.
const so = S.sortRows(sh([["b", "2", "x"], ["a", "2", "y"], ["", "", "z"], ["c", "1", "w"]]), 0, 3, [{ c: 1, down: false }, { c: 0, down: false }], 0, 1);
eq("sort", so.m, [["c", "1", "x"], ["a", "2", "y"], ["b", "2", "z"], ["", "", "w"]]);
eq("region", S.regionOf([["a", "b", ""], ["c", "", ""], ["", "", ""], ["", "", "x"]], 0, 0), [0, 0, 1, 1]);

// Cut and paste: formulas that read the cells follow, on every tab.
const cutB: S.Book = { nr: { N: "Sheet1!A1" }, tabs: [sh([["7", "=A1+1", "=B1"], ["", "", ""]]), sh([["=Sheet1!A1", "=SUM(Sheet1!A1:C1)"]])] };
const mv = S.moveBlock(cutB, 0, [0, 0, 0, 1], 0, 1, 1);
eq("cut here", [mv.tabs[0]!.m, mv.tabs[1]!.m, mv.nr], [[["", "", "=C2"], ["", "7", "=B2+1"]], [["=Sheet1!B2", "=SUM(Sheet1!A1:C1)"]], { N: "Sheet1!B2" }]);
const mt = S.moveBlock(cutB, 0, [0, 1, 0, 1], 1, 2, 0);
eq("cut to another tab", [mt.tabs[0]!.m[0], mt.tabs[1]!.m[2]], [["7", "", "=Sheet2!A3"], ["=Sheet1!A1+1", ""]]);
eq("ranges typed", [S.areaOf("b2:c4", 10, 5), S.areaOf("'My Tab'!A1", 10, 5), S.areaOf("C:C", 10, 5), S.areaOf("A1+B2", 10, 5), S.areaOf("Z99", 10, 5)], [{ b: [1, 1, 3, 2] }, { tab: "My Tab", b: [0, 0, 0, 0] }, { b: [0, 2, 9, 2] }, null, null]);
eq("empty rows left out", S.shownRows({ cols: ["a"], rows: [["b"], [""], [""]] }), [["a"], ["b"]]);

// Filters, rules, checks, formats.
eq("filter hides", [...S.rowsOff(rich.tabs[0]!, S.computeBook(rich)[0]!.v)].sort(), [2]);
const lk = S.ruleLooks(0, rich, S.computeBook(rich));
eq("rule looks", [lk["1:1"], lk["2:1"]?.bg], [{ bg: "#ffffff" }, "#ffcccc"]);
eq("checks", [S.checkOk({ op: "num" }, "x"), S.checkOk({ op: "email" }, "a@b.co"), S.checkOk({ op: "btw", a: "1", z: "5" }, "3")], [false, true, true]);
eq("show", [S.show("1234.5", { nf: "u" }), S.show("-3", { nf: "a" }), S.show("0.256", { nf: "p", d: 1 }), S.show("45000", { nf: "d" }), S.show("0.5", { nf: "t" }), S.show("1500000", { nf: "k", np: '0.0,,"M"' })], ["$1,234.50", "$ (3.00)", "25.6%", "Mar 15, 2023", "12:00 PM", "1.5M"]);
// Nothing unsafe gets in.
const evil = save({ cols: ["a"], rows: [["b"]], fmt: { e: 2, c: { "0:0": { ln: "javascript:alert(1)", bg: "url(x)", ff: "__proto__", nt: 5 }, "5000:0": { b: 1 } }, g: [[0, 0, 99, 99], [1, 0, 0, 0]], cf: [{ b: [0, 0, 1, 0], op: "constructor" }], z: [999, 0] }, more: [{ name: "x" }, { name: "X" }], nr: { A1: "B2", ok: "A1", __proto__x: "=EVIL(" } });
eq("unsafe dropped", evil.fmt, undefined);
eq("same names told apart", evil.more!.map((t) => t.name), ["x", "X 2"]);
console.log(`${ok} ok, ${bad} failed`);
process.exit(bad ? 1 : 0);
