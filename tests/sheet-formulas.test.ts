// Dec 29: the sheets' formulas give what Google Sheets gives. Run: npx tsx tests/sheet-formulas.ts
import { adjust, computeTabs, excelFormula, formulaOk, FUNCS, moveIn, moveRefs, pattern, tidyFormula } from "@/lib/notebook/formulas";
let bad = 0, n = 0;
const eq = (what: string, got: unknown, want: unknown) => { n++; if (JSON.stringify(got) !== JSON.stringify(want)) { bad++; console.log(`FAIL ${what}\n     got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`); } };
//          A          B       C        D            E          F
const M = [["Name", "Hours", "Type", "Date", "Start", "End"],
  ["Ann", "10", "Clinical", "1/5/2026", "9:00 AM", "11:30 AM"],
  ["Bob", "20", "Research", "2/10/2026", "1:00 PM", "2:15 PM"],
  ["Cat", "5", "Clinical", "3/15/2026", "8:00 AM", "8:45 AM"],
  ["Dan", "", "Shadowing", "12/31/2025", "", ""],
  ["Bob", "7.5", "Research", "1/5/2026", "", ""]];
const other = { name: "My Budget", m: [["Item", "Cost"], ["Fee", "$175"], ["Trip", "$1,200.50"]] };
const run = (f: string) => { const m = M.map((r) => [...r, ""]); m[0]![6] = f; return computeTabs([{ name: "Sheet1", m }, other], { GOAL: "Sheet1!B2" })[0]!; };
const val = (f: string) => run(f).v[0]![6]!;
const spill = (f: string) => { const r = run(f), [h, w] = r.x["0:6"] ?? [1, 1]; return r.v.slice(0, h).map((x) => x.slice(6, 6 + w)); };
const cases: [string, string][] = [
  ["=2^3", "8"], ["=-2^2", "4"], ["=2^3^2", "64"], ["=1+2*3", "7"], ["=50%", "0.5"], ["=10&\"x\"", "10x"], ["=\"a\"=\"A\"", "TRUE"], ["=1/0", "#DIV/0!"], ["=NOPE(1)", "#NAME?"], ["=1+", "#ERROR!"], ["=\"a\"+1", "#VALUE!"], ["=A20", ""], ["=IF(B2>100,\"x\",\"\")", ""], ["=IFERROR(1/0,\"\")", ""],
  ["=SUM(B2:B6)", "42.5"], ["=SUM(B:B)", "42.5"], ["=SUM(B2:B)", "42.5"], ["=SUM(B1:B3,5)", "35"], ["=AVERAGE(B2:B6)", "10.625"], ["=COUNT(B2:B6)", "4"], ["=COUNTA(A2:A)", "5"], ["=COUNTBLANK(B2:B6)", "1"], ["=COUNTUNIQUE(A2:A6)", "4"], ["=MAX(B:B)", "20"], ["=MIN(D2:D6)", "12/31/2025"], ["=MAX(D2:D6)", "3/15/2026"], ["=MEDIAN(1,2,3,4)", "2.5"], ["=MODE(1,2,2,3)", "2"],
  ["=STDEV(2,4,4,4,5,5,7,9)", "2.13808993529940"], ["=STDEVP(2,4,4,4,5,5,7,9)", "2"], ["=LARGE(B2:B6,2)", "10"], ["=SMALL(B2:B6,1)", "5"], ["=RANK(10,B2:B6)", "2"], ["=PERCENTILE(B2:B6,0.5)", "8.75"], ["=QUARTILE(B2:B6,1)", "6.875"], ["=SUMPRODUCT(B2:B4,B2:B4)", "525"], ["=SUMPRODUCT((C2:C6=\"Research\")*(B2:B6>10))", "1"], ["=SUBTOTAL(9,B2:B6)", "42.5"],
  ["=COUNTIF(C2:C6,\"Clinical\")", "2"], ["=COUNTIF(B2:B6,\">=10\")", "2"], ["=COUNTIF(A2:A6,\"B*\")", "2"], ["=COUNTIF(D2:D6,\">1/5/2026\")", "2"], ["=COUNTIF(D2:D6,D2)", "2"], ["=SUMIF(C2:C6,\"Clinical\",B2:B6)", "15"], ["=SUMIF(C:C,\"Research\",B:B)", "27.5"], ["=SUMIF(C2:C6,\"Clinical\",B2)", "15"], ["=AVERAGEIF(C2:C6,\"Research\",B2:B6)", "13.75"], ["=COUNTIFS(C2:C6,\"Research\",B2:B6,\">10\")", "1"], ["=SUMIFS(B2:B6,C2:C6,\"Research\",A2:A6,\"Bob\")", "27.5"], ["=MAXIFS(B2:B6,C2:C6,\"Clinical\")", "10"], ["=AVERAGEIFS(B2:B6,C2:C6,\"Nope\")", "#DIV/0!"],
  ["=IFS(B2>50,\"a\",B2>5,\"b\")", "b"], ["=SWITCH(C2,\"Research\",1,\"Clinical\",2,9)", "2"], ["=SWITCH(\"q\",\"a\",1,9)", "9"], ["=CHOOSE(2,\"a\",\"b\")", "b"], ["=AND(B2>5,B3>5)", "TRUE"], ["=XOR(TRUE,TRUE)", "FALSE"], ["=NOT(FALSE)", "TRUE"], ["=IFNA(VLOOKUP(\"Zed\",A2:B6,2,FALSE),\"none\")", "none"], ["=ISBLANK(B5)", "TRUE"], ["=ISNUMBER(B2)", "TRUE"], ["=ISTEXT(A2)", "TRUE"], ["=ISERROR(1/0)", "TRUE"], ["=ISNA(NA())", "TRUE"], ["=ISEMAIL(\"a@b.co\")", "TRUE"], ["=ISDATE(D2)", "TRUE"],
  ["=ROUND(2.345,2)", "2.35"], ["=ROUND(-2.5)", "-3"], ["=ROUNDUP(2.001,0)", "3"], ["=ROUNDDOWN(-2.9)", "-2"], ["=CEILING(7,5)", "10"], ["=FLOOR(7,5)", "5"], ["=MROUND(7,5)", "5"], ["=MOD(-3,5)", "2"], ["=INT(-1.5)", "-2"], ["=TRUNC(-1.55,1)", "-1.5"], ["=POWER(2,10)", "1024"], ["=SQRT(-1)", "#NUM!"], ["=FACT(5)", "120"], ["=COMBIN(5,2)", "10"], ["=GCD(12,18)", "6"], ["=LCM(4,6)", "12"], ["=ROUND(PMT(0.05/12,360,200000),2)", "-1073.64"], ["=ROUND(FV(0.05,10,-100),2)", "1257.79"], ["=ROUND(LOG(8,2),6)", "3"],
  ["=CONCATENATE(A2,\" \",B2)", "Ann 10"], ["=TEXTJOIN(\", \",TRUE,A2:A4)", "Ann, Bob, Cat"], ["=JOIN(\"-\",A2:A3)", "Ann-Bob"], ["=PROPER(\"jane o'neil MD\")", "Jane O'neil Md"], ["=LEFT(\"abc\",2)", "ab"], ["=RIGHT(\"abc\",2)", "bc"], ["=MID(\"abcdef\",2,3)", "bcd"], ["=FIND(\"c\",\"abc\")", "3"], ["=SEARCH(\"C\",\"abc\")", "3"], ["=FIND(\"C\",\"abc\")", "#VALUE!"], ["=SUBSTITUTE(\"a-b-c\",\"-\",\"+\",2)", "a-b+c"], ["=REPLACE(\"abcdef\",2,3,\"X\")", "aXef"], ["=REPT(\"ab\",3)", "ababab"], ["=EXACT(\"a\",\"A\")", "FALSE"], ["=VALUE(\"$1,200\")", "1200"], ["=TEXT(1234.5,\"$#,##0.00\")", "$1,234.50"], ["=TEXT(0.256,\"0.0%\")", "25.6%"], ["=TEXT(D2,\"mmmm d, yyyy\")", "January 5, 2026"], ["=TEXT(D2,\"dddd\")", "Monday"], ["=TEXT(E3,\"h:mm am/pm\")", "1:00 PM"], ["=TEXT(5,\"000\")", "005"], ["=DOLLAR(5)", "$5.00"], ["=LEN(\"héllo\")", "5"], ["=REGEXMATCH(\"abc123\",\"[0-9]+\")", "TRUE"], ["=REGEXEXTRACT(\"abc123\",\"[0-9]+\")", "123"], ["=REGEXREPLACE(\"a1b2\",\"[0-9]\",\"\")", "ab"], ["=REGEXMATCH(\"aaaa\",\"(a+)+$\")", "TRUE"],
  ["=DATE(2026,14,1)", "2/1/2027"], ["=YEAR(D2)", "2026"], ["=MONTH(D3)", "2"], ["=DAY(D3)", "10"], ["=HOUR(E3)", "13"], ["=WEEKDAY(D2)", "2"], ["=WEEKDAY(D2,2)", "1"], ["=D3-D2", "36"], ["=D2+7", "1/12/2026"], ["=7+D2", "1/12/2026"], ["=DAYS(D3,D2)", "36"], ["=EDATE(\"1/31/2026\",1)", "2/28/2026"], ["=EOMONTH(D2,0)", "1/31/2026"], ["=DATEDIF(D5,D3,\"M\")", "1"], ["=DATEDIF(D5,D3,\"D\")", "41"], ["=NETWORKDAYS(D2,\"1/16/2026\")", "10"], ["=WORKDAY(D2,5)", "1/12/2026"], ["=WEEKNUM(D2)", "2"], ["=ISOWEEKNUM(D2)", "2"], ["=D2>D5", "TRUE"], ["=DATEVALUE(\"1/1/2026\")", "46023"],
  ["=F2-E2", "2:30:00"], ["=(F2-E2)*24", "2.5"], ["=E2+TIME(1,30,0)", "10:30 AM"],
  ["=VLOOKUP(\"Bob\",A2:C6,3,FALSE)", "Research"], ["=VLOOKUP(\"bob\",A:C,2,0)", "20"], ["=VLOOKUP(12,{5,\"lo\";10,\"mid\";20,\"hi\"},2)", "mid"], ["=VLOOKUP(\"Bob\",A2:C6,9,FALSE)", "#REF!"], ["=HLOOKUP(\"Hours\",A1:F6,3,FALSE)", "20"], ["=XLOOKUP(\"Cat\",A2:A6,B2:B6)", "5"], ["=XLOOKUP(\"Zed\",A2:A6,B2:B6,\"no\")", "no"], ["=INDEX(A2:C6,2,3)", "Research"], ["=INDEX(B2:B6,MATCH(\"Cat\",A2:A6,0))", "5"], ["=MATCH(8,{1,5,10},1)", "2"], ["=ROW(B5)", "5"], ["=COLUMN()", "7"], ["=ROWS(A2:A6)", "5"], ["=OFFSET(A1,2,1)", "20"], ["=SUM(OFFSET(B2,0,0,2,1))", "30"], ["=INDIRECT(\"B\"&3)", "20"], ["=ADDRESS(2,3)", "$C$2"], ["=GOAL*2", "20"],
  ["='My Budget'!B2+1", "176"], ["=SUM('My Budget'!B:B)", "1375.5"], ["='my budget'!A2", "Fee"], ["=Nope!A1", "#REF!"], ["=SUM(FILTER(B2:B6,C2:C6=\"Clinical\"))", "15"], ["=FILTER(A2:A6,B2:B6>100)", "#N/A"], ["=G1", "#LOOP!"],
];
for (const [f, w] of cases) eq(f, f.startsWith("=STDEV(") ? Number(val(f)).toFixed(8) : val(f), f.startsWith("=STDEV(") ? Number(w).toFixed(8) : w);
eq("UNIQUE", spill("=UNIQUE(A2:A6)"), [["Ann"], ["Bob"], ["Cat"], ["Dan"]]);
eq("SORT", spill("=SORT(A2:B6,2,FALSE)"), [["Bob", "20"], ["Ann", "10"], ["Bob", "7.5"], ["Cat", "5"], ["Dan", ""]]);
eq("FILTER two tests", spill("=FILTER(A2:B6,C2:C6=\"Research\",B2:B6<10)"), [["Bob", "7.5"]]);
eq("SPLIT", spill("=SPLIT(\"a, b,c\",\", \")"), [["a", "b", "c"]]);
eq("SEQUENCE", spill("=SEQUENCE(2,2)"), [["1", "2"], ["3", "4"]]);
eq("TRANSPOSE", spill("=TRANSPOSE(A2:B3)"), [["Ann", "Bob"], ["10", "20"]]);
eq("ARRAYFORMULA", spill("=ARRAYFORMULA(B2:B4*2)"), [["20"], ["40"], ["10"]]);
eq("PIVOT", spill("=PIVOT(A1:C6,3,0,2,\"SUM\")"), [["Type", "SUM of Hours"], ["Clinical", "15"], ["Research", "27.5"], ["Shadowing", "0"], ["Grand Total", "42.5"]]);
eq("blocked result", computeTabs([{ m: [["=SEQUENCE(3)", ""], ["", ""], ["mine", ""]] }])[0]!.v[0]![0], "#REF!");
eq("a result other formulas use", computeTabs([{ m: [["=SUM(B1:B9)", "=SEQUENCE(3)"], ["", ""]] }])[0]!.v[0]![0], "6");
eq("'= stays text", computeTabs([{ m: [["'=A2", "=LEN(A1)"]] }])[0]!.v[0], ["=A2", "3"]);
eq("long chain", computeTabs([{ m: Array.from({ length: 900 }, (_, i) => [i === 899 ? "1" : `=A${i + 2}+1`]) }])[0]!.v[0]![0], "900");
eq("copied", moveRefs("=$A1+B$2+SUM(C:C)+'My Budget'!A1&\"A1\"", 1, 1), "=$A2+C$2+SUM(D:D)+'My Budget'!B2&\"A1\"");
eq("copied off the edge", moveRefs("=A1", -1, 0), "=#REF!");
const own = (p: string) => !p;
eq("row in", adjust("=SUM(A2:A5)+A7+Other!A7", "r", 3, 1, own), "=SUM(A2:A6)+A8+Other!A7");
eq("row out", adjust("=A3+SUM(A2:A5)", "r", 2, -1, own), "=#REF!+SUM(A2:A4)");
eq("open range", adjust("=SUM(A2:A)+SUM(3:4)", "r", 0, 1, own), "=SUM(A3:A)+SUM(4:5)");
eq("column in a whole column", adjust("=SUM(B:C)", "c", 1, 1, own), "=SUM(C:D)");
eq("row moved", moveIn("=A2+A5", "r", 1, 1, 5, own), "=A5+A4");
eq("LOG10 isn't a cell", moveRefs("=LOG10(A1)", 1, 0), "=LOG10(A2)");
eq("tidy", tidyFormula("=sum(a1,'my budget'!b2", ["My Budget"]), "=SUM(A1,'My Budget'!B2)");
eq("tidy quote", tidyFormula("=if(a1=\"yes,1"), "=IF(A1=\"yes,1\")");
eq("pattern", [pattern(-1234.5, "#,##0.00;(#,##0.00)"), pattern(0, "0;-0;\"none\""), pattern(12345, "0.0E+00"), pattern(5, "0 \"hrs\""), pattern(1500000, "0.0,,\"M\"")], ["(1,234.50)", "none", "1.2E+04", "5 hrs", "1.5M"]);
eq("excel", [formulaOk("=SUM(A1:A9)"), formulaOk("=UNIQUE(A1:A9)"), formulaOk("=SUM(A2:A)"), excelFormula("=ifs(A1;1)")], [true, false, false, "_xlfn.IFS(A1,1)"]);
const big = Array.from({ length: 1000 }, (_, i) => [String(i), String(i % 7), `=SUMIF(B:B,B${i + 1},A:A)`, `=A${i + 1}*2`]), t0 = Date.now(); computeTabs([{ m: big }]); const ms = Date.now() - t0;
console.log(`${n - bad} ok, ${bad} failed. ${FUNCS.length} functions. 2,000 formulas over 1,000 rows: ${ms} ms`);
process.exit(bad ? 1 : 0);
