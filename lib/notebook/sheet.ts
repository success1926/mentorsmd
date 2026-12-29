// The Notebook's sheets, with cell looks, number formats and formulas (the same code as AdmitMD's sheets).
// Used by the editor (SheetGrid), the server's checks and the downloads.
//
// What's saved stays { cols, rows } of plain text, so anything that only reads those keeps working: a
// formula's cell holds its worked-out value there, and the formula itself sits in fmt.f. Row 1 is the column names.

export type CellFmt = { b?: 1; i?: 1; u?: 1; s?: 1; tc?: string; bg?: string; al?: "l" | "c" | "r"; nf?: "n" | "p" | "u" | "d"; d?: number; w?: 1; cb?: 1; dd?: number };
// Keys are "row:col", counting from 0 with the column names as row 0. f: [formula, the value it had]. If the cell's
// text is no longer that value (changed somewhere that doesn't know formulas), the text wins.
// n: how many rows there were when it was saved. o: the dropdown lists (a cell's dd is the list's place in it).
// A checkbox (cb) keeps TRUE or FALSE as its text, as Google Sheets does.
export type SheetFmt = { c?: Record<string, CellFmt>; f?: Record<string, [string, string]>; w?: Record<string, number>; h?: Record<string, number>; o?: string[][]; n?: number };
export type SheetData = { cols: string[]; rows: string[][]; fmt?: SheetFmt };
export type SheetLimits = { cols: number; rows: number; cell: number; head: number };
export const NB_SHEET_MAX: SheetLimits = { cols: 30, rows: 500, cell: 2000, head: 120 };
const MAX_FORMULAS = 1000;
const MAX_FORMULA = 500;

// Text colors (hex) and cell colors (hex), by name. Only these names are ever saved.
export const TEXT_COLORS: Record<string, [string, string]> = {
  red: ["Red", "#b3261e"], orange: ["Orange", "#b35309"], green: ["Green", "#1f7a45"], blue: ["Blue", "#1f5fa8"], purple: ["Purple", "#6b3fa0"], gray: ["Gray", "#66716b"],
};
export const FILL_COLORS: Record<string, [string, string]> = {
  yellow: ["Yellow", "#fff3b8"], green: ["Green", "#d5eedd"], blue: ["Blue", "#d6e6f8"], pink: ["Pink", "#fadbe3"], orange: ["Orange", "#fde2c4"], purple: ["Purple", "#e7dcf5"], gray: ["Gray", "#e4e8e6"],
};

// The editor's view of a sheet: one block of text with the column names as row 0 and formulas in place.
export type Sh = { m: string[][]; c: Record<string, CellFmt>; w: Record<string, number>; h: Record<string, number>; o?: string[][] };
export const colName = (i: number): string => (i < 26 ? String.fromCharCode(65 + i) : String.fromCharCode(64 + Math.floor(i / 26)) + String.fromCharCode(65 + (i % 26)));
export const cellName = (r: number, c: number) => `${colName(c)}${r + 1}`;
export const isFormula = (t: string) => t.length > 1 && t[0] === "=";

export function toSheet(g: SheetData): Sh {
  const n = g.cols.length;
  const m = [g.cols, ...g.rows.map((r) => (r.length === n ? r : g.cols.map((_, j) => r[j] ?? "")))];
  for (const [k, [f, val]] of Object.entries(g.fmt?.f ?? {})) {
    const [r, c] = k.split(":").map(Number) as [number, number];
    if (m[r]?.[c] !== val) continue;
    if (m[r] === g.cols || m[r] === g.rows[r - 1]) m[r] = [...m[r]!];
    m[r]![c] = f;
  }
  return { m, c: g.fmt?.c ?? {}, w: g.fmt?.w ?? {}, h: g.fmt?.h ?? {}, o: g.fmt?.o ?? [] };
}
export function fromSheet(s: Sh): SheetData {
  const v = compute(s.m);
  const f: Record<string, [string, string]> = {};
  if (v !== s.m) s.m.forEach((row, r) => row.forEach((t, c) => { if (isFormula(t)) f[`${r}:${c}`] = [t, v[r]![c]!]; }));
  const has = (o: object) => Object.keys(o).length > 0;
  const fmt: SheetFmt = { ...(has(s.c) ? { c: s.c } : {}), ...(has(f) ? { f } : {}), ...(has(s.w) ? { w: s.w } : {}), ...(has(s.h) ? { h: s.h } : {}), ...(s.o?.length ? { o: s.o } : {}) };
  return { cols: v[0] ?? [], rows: v.slice(1), ...(has(fmt) ? { fmt: { ...fmt, n: Math.max(0, v.length - 1) } } : {}) };
}

// ---------------------------------------------------------------------------
// Numbers and dates
// ---------------------------------------------------------------------------

const NUM = /^([-+]?)(\$?)(\d{1,3}(?:,\d{3})+|\d*)(\.\d*)?(%?)$/;
export function parseNum(t: string): number | null {
  const x = t.trim();
  const k = /\d/.test(x) ? NUM.exec(x) : null;
  if (!k) return null;
  const whole = k[3]!.replace(/,/g, "");
  // 02139 is a ZIP code, and 16+ digits is an ID.
  if ((whole.length > 1 && whole[0] === "0") || whole.length > 15) return null;
  const n = Number(`${whole || "0"}${k[4] === "." ? "" : k[4] ?? ""}`) * (k[1] === "-" ? -1 : 1);
  return k[5] ? n / 100 : n;
}
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function parseDate(t: string): [number, number, number] | null {
  const x = t.trim();
  let y = 0, mo = 0, d = 0;
  let k: RegExpExecArray | null;
  if ((k = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(x))) [y, mo, d] = [+k[1]!, +k[2]!, +k[3]!];
  else if ((k = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4}|\d{2})$/.exec(x))) [mo, d, y] = [+k[1]!, +k[2]!, +k[3]! < 100 ? 2000 + +k[3]! : +k[3]!];
  else if ((k = /^([A-Za-z]{3,9})\.? (\d{1,2}),? (\d{4})$/.exec(x))) [mo, d, y] = [MONTHS.findIndex((m) => k![1]!.toLowerCase().startsWith(m.toLowerCase())) + 1, +k[2]!, +k[3]!];
  else return null;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return mo >= 1 && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d ? [y, mo, d] : null;
}
export const decimalsOf = (f: CellFmt | undefined) => f?.d ?? (f?.nf === "p" ? 0 : 2);
// How a cell's value reads on the screen and in the downloads.
export function show(t: string, f: CellFmt | undefined): string {
  if (f?.cb) return t === "TRUE" ? "TRUE" : !t || t === "FALSE" ? "FALSE" : t;
  if (!t || !f?.nf) return t;
  if (f.nf === "d") {
    const d = parseDate(t);
    return d ? `${MONTHS[d[1] - 1]} ${d[2]}, ${d[0]}` : t;
  }
  const n = parseNum(t);
  if (n === null) return t;
  const d = decimalsOf(f);
  const num = (x: number) => x.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
  if (f.nf === "p") return `${num(n * 100)}%`;
  return f.nf === "u" ? `${n < 0 ? "-" : ""}$${num(Math.abs(n))}` : num(n);
}
const isErr = (t: string) => /^#(REF!|DIV\/0!|VALUE!|NAME\?|ERROR!|LOOP!)$/.test(t);
export const alignOf = (t: string, f: CellFmt | undefined): "l" | "c" | "r" => f?.al ?? (f?.cb ? "c" : parseNum(t) !== null || (f?.nf === "d" && parseDate(t)) ? "r" : isErr(t) ? "c" : "l");

// ---------------------------------------------------------------------------
// Formulas: + - * / ( ) % & and comparisons, words in quotes, cell names, and the functions in FUNCS
// ---------------------------------------------------------------------------

class Bad extends Error {}
type Val = number | string; // a string is text that isn't a number; yes and no are "TRUE" and "FALSE"
type Get = (r: number, c: number) => Val;
type Arg = { f: () => Val; box?: [number, number, number, number]; cell?: boolean };
const TOKEN = /\s*(?:(\d+\.?\d*(?:E[-+]?\d+)?|\.\d+)|(\$?[A-Z]{1,2}\$?[1-9]\d{0,3})(?![A-Z0-9(])|([A-Z]+)(?=\s*\()|(<=|>=|<>|[-+*/(),;:%&=<>])|(#REF!)|("(?:[^"]|"")*")|(TRUE|FALSE)(?![A-Z0-9]))/y;
export const FUNCS = ["SUM", "AVERAGE", "COUNT", "MIN", "MAX", "COUNTA", "MEDIAN", "COUNTIF", "SUMIF", "AVERAGEIF", "IF", "IFERROR", "AND", "OR", "NOT", "ROUND", "ABS", "CONCATENATE", "LEN", "UPPER", "LOWER", "TRIM", "TODAY"];
// Capitals everywhere except inside quotes.
const outside = (f: string, fn: (part: string) => string) => f.split(/("(?:[^"]|"")*")/).map((x, i) => (i % 2 ? x : fn(x))).join("");
export const upper = (f: string) => outside(f, (x) => x.toUpperCase());
// A formula as it's kept: capitals, and any brackets left open closed.
export function tidyFormula(f: string): string {
  let t = f.trim();
  if (t.split('"').length % 2 === 0) t = `${t.replace(/\)+$/, "")}"${/\)+$/.exec(t)?.[0] ?? ""}`; // a quote left open
  t = upper(t);
  let open = 0;
  outside(t, (x) => { open += x.split("(").length - x.split(")").length; return x; });
  return t + ")".repeat(Math.max(0, open));
}
export function refOf(t: string): [number, number] {
  const k = /^\$?([A-Z]{1,2})\$?(\d+)$/.exec(t)!;
  let c = 0;
  for (const ch of k[1]!) c = c * 26 + ch.charCodeAt(0) - 64;
  return [+k[2]! - 1, c - 1];
}
const DAY = 86400000;
export const dayNo = (t: string): number | null => { const d = parseDate(t); return d ? Date.UTC(d[0], d[1] - 1, d[2]) / DAY : null; };
const dayText = (n: number) => { const d = new Date(Math.round(n) * DAY); return `${d.getUTCMonth() + 1}/${d.getUTCDate()}/${d.getUTCFullYear()}`; };
const yes = (b: boolean) => (b ? "TRUE" : "FALSE");
function num(v: Val): number {
  if (typeof v === "number") return v;
  if (v === "" || v === "FALSE") return 0;
  if (v === "TRUE") return 1;
  throw new Bad(isErr(v) ? v : "#VALUE!");
}
const text = (v: Val): string => { if (typeof v === "string" && isErr(v)) throw new Bad(v); return typeof v === "number" ? String(Number(v.toPrecision(12))) : v; };
function truth(v: Val): boolean {
  if (v === "TRUE") return true;
  return num(v) !== 0;
}
function order(a: Val, b: Val): number {
  text(a); text(b);
  if (typeof a === "number" && b === "") b = 0;
  if (typeof b === "number" && a === "") a = 0;
  if (typeof a === "number" && typeof b === "number") return a - b;
  if (typeof a === "string" && typeof b === "string") {
    const x = dayNo(a), y = dayNo(b);
    return x !== null && y !== null ? x - y : a.localeCompare(b, "en", { sensitivity: "base" });
  }
  return typeof a === "number" ? -1 : 1; // numbers come before words
}
const holds = (op: string, d: number) => (op === "=" ? d === 0 : op === "<>" ? d !== 0 : op === "<" ? d < 0 : op === ">" ? d > 0 : op === "<=" ? d <= 0 : d >= 0);
// What COUNTIF and SUMIF look for: 5, "Done", ">=5", "Dr*".
function test(want: Val): (v: Val) => boolean {
  if (typeof want === "number") return (v) => v === want;
  const k = /^(<=|>=|<>|=|<|>)?([\s\S]*)$/.exec(want)!;
  const op = k[1] ?? "=", rest = k[2]!;
  const n = parseNum(rest);
  if (n !== null) return (v) => (typeof v === "number" ? holds(op, v - n) : op === "<>");
  if ((op === "=" || op === "<>") && /[*?]/.test(rest)) {
    const re = new RegExp(`^${rest.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".")}$`, "is");
    return (v) => (typeof v === "string" && re.test(v)) === (op === "=");
  }
  if (op === "=" || op === "<>") return (v) => (typeof v === "string" && !isErr(v) && order(v, rest) === 0) === (op === "=");
  return (v) => typeof v === "string" && v !== "" && !isErr(v) && holds(op, order(v, rest));
}
function run(formula: string, get: Get): Val {
  const src = upper(formula.slice(1));
  const toks: { k: "n" | "r" | "f" | "o" | "s"; t: string }[] = [];
  TOKEN.lastIndex = 0;
  const end = src.trimEnd().length;
  while (TOKEN.lastIndex < end) {
    const k = TOKEN.exec(src);
    if (!k) throw new Bad("#ERROR!");
    if (k[5]) throw new Bad("#REF!");
    toks.push(k[1] ? { k: "n", t: k[1] } : k[2] ? { k: "r", t: k[2] } : k[3] ? { k: "f", t: k[3] } : k[6] ? { k: "s", t: k[6].slice(1, -1).replace(/""/g, '"') } : k[7] ? { k: "s", t: k[7] } : { k: "o", t: k[4]! });
  }
  // Read into small functions first, worked out after, so the side of an IF that isn't used never counts.
  let i = 0;
  type F = () => Val;
  const is = (...t: string[]) => toks[i]?.k === "o" && t.includes(toks[i]!.t);
  const eat = (t: string) => { if (!is(t)) throw new Bad("#ERROR!"); i++; };
  const compare = (): F => { let a = join(); while (is("=", "<>", "<", ">", "<=", ">=")) { const op = toks[i++]!.t, x = a, y = join(); a = () => yes(holds(op, order(x(), y()))); } return a; };
  const join = (): F => { let a = add(); while (is("&")) { i++; const x = a, y = add(); a = () => text(x()) + text(y()); } return a; };
  const plus = (p: Val, q: Val, minus: boolean): Val => {
    // Dates: one minus another is the days between; a date and a number is another date.
    const x = typeof p === "string" ? dayNo(p) : null, y = typeof q === "string" ? dayNo(q) : null;
    if (x !== null && y !== null && minus) return x - y;
    if (x !== null && y === null) return dayText(x + num(q) * (minus ? -1 : 1));
    if (y !== null && x === null && !minus) return dayText(y + num(p));
    return minus ? num(p) - num(q) : num(p) + num(q);
  };
  const add = (): F => { let a = mul(); while (is("+", "-")) { const m = toks[i++]!.t === "-", x = a, y = mul(); a = () => plus(x(), y(), m); } return a; };
  const mul = (): F => {
    let a = unary();
    while (is("*", "/")) {
      const div = toks[i++]!.t === "/", x = a, y = unary();
      a = () => { const p = num(x()), q = num(y()); if (div && q === 0) throw new Bad("#DIV/0!"); return div ? p / q : p * q; };
    }
    return a;
  };
  const unary = (): F => {
    if (is("-")) { i++; const x = unary(); return () => -num(x()); }
    if (is("+")) { i++; return unary(); }
    let a = atom();
    while (is("%")) { i++; const x = a; a = () => num(x()) / 100; }
    return a;
  };
  const atom = (): F => {
    const t = toks[i];
    if (!t) throw new Bad("#ERROR!");
    if (t.k === "n") { i++; const n = Number(t.t); return () => n; }
    if (t.k === "s") { i++; return () => t.t; }
    if (t.k === "r") { i++; const [r, c] = refOf(t.t); return () => get(r, c); }
    if (t.k === "f") { i++; return call(t.t); }
    eat("(");
    const v = compare();
    eat(")");
    return v;
  };
  const call = (name: string): F => {
    if (!FUNCS.includes(name)) throw new Bad("#NAME?");
    const args: Arg[] = [];
    eat("(");
    if (!is(")"))
      for (;;) {
        const a = toks[i], b = toks[i + 2];
        if (a?.k === "r" && toks[i + 1]?.t === ":" && b?.k === "r") {
          i += 3;
          const [r1, c1] = refOf(a.t), [r2, c2] = refOf(b.t);
          args.push({ box: [Math.min(r1, r2), Math.min(c1, c2), Math.max(r1, r2), Math.max(c1, c2)], f: () => { throw new Bad("#VALUE!"); } });
        } else {
          const cell = a?.k === "r" && toks[i + 1]?.k === "o" && [",", ";", ")"].includes(toks[i + 1]!.t);
          args.push({ f: compare(), cell });
        }
        if (is(",", ";")) i++;
        else break;
      }
    eat(")");
    const need = (lo: number, hi = lo) => { if (args.length < lo || args.length > hi) throw new Bad("#ERROR!"); };
    const cells = (x: Arg): Val[] => {
      if (!x.box) return [x.f()];
      const out: Val[] = [], [r1, c1, r2, c2] = x.box;
      for (let r = r1; r <= r2 && r < 1000; r++) for (let c = c1; c <= c2 && c < 60; c++) out.push(get(r, c));
      return out;
    };
    const numbers = (soft: boolean) => args.flatMap((x) => cells(x).flatMap((v) => {
      if (typeof v === "number") return [v];
      if (soft) return [];
      if (isErr(v)) throw new Bad(v);
      if (!x.box && !x.cell && v !== "") throw new Bad("#VALUE!");
      return [];
    }));
    const total = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
    const mean = (xs: number[]) => { if (!xs.length) throw new Bad("#DIV/0!"); return total(xs) / xs.length; };
    const v = (n: number) => args[n]!.f();
    // The cells beside the ones that match, as SUMIF(A2:A9, "Done", B2:B9).
    const matching = (): number[] => {
      const [a, , b] = args as [Arg, Arg, Arg?];
      if (!a.box) throw new Bad("#VALUE!");
      const ok = test(v(1)), [r1, c1, r2, c2] = a.box, out: number[] = [];
      const at = b?.box ?? a.box;
      for (let r = r1; r <= r2 && r < 1000; r++) for (let c = c1; c <= c2 && c < 60; c++) if (ok(get(r, c))) { const x = get(at[0] + r - r1, at[1] + c - c1); if (typeof x === "number") out.push(x); }
      return out;
    };
    switch (name) {
      case "SUM": return () => total(numbers(false));
      case "AVERAGE": return () => mean(numbers(false));
      case "COUNT": return () => numbers(true).length;
      case "MIN": case "MAX": return () => { const xs = numbers(false); return xs.length ? xs.reduce((a, b) => (name === "MIN" ? Math.min(a, b) : Math.max(a, b))) : 0; };
      case "MEDIAN": return () => { const xs = numbers(false).sort((a, b) => a - b), m = xs.length >> 1; if (!xs.length) throw new Bad("#VALUE!"); return xs.length % 2 ? xs[m]! : (xs[m - 1]! + xs[m]!) / 2; };
      case "COUNTA": return () => args.flatMap(cells).filter((x) => x !== "").length;
      case "COUNTIF": need(2); return () => { if (!args[0]!.box && !args[0]!.cell) throw new Bad("#VALUE!"); const ok = test(v(1)); return cells(args[0]!).filter(ok).length; };
      case "SUMIF": need(2, 3); return () => total(matching());
      case "AVERAGEIF": need(2, 3); return () => mean(matching());
      case "IF": need(2, 3); return () => (truth(v(0)) ? v(1) : args[2] ? v(2) : "FALSE");
      case "IFERROR": need(1, 2); return () => { try { const x = v(0); if (typeof x !== "string" || !isErr(x)) return x; } catch (e) { if (!(e instanceof Bad)) throw e; } return args[1] ? v(1) : ""; };
      case "AND": case "OR": need(1, 99); return () => { const xs = args.flatMap((x) => (x.box ? cells(x).filter((y) => y !== "") : [v(args.indexOf(x))])).map(truth); return yes(name === "AND" ? xs.every(Boolean) : xs.some(Boolean)); };
      case "NOT": need(1); return () => yes(!truth(v(0)));
      case "ROUND": need(1, 2); return () => { const n = num(v(0)), d = args[1] ? Math.trunc(num(v(1))) : 0, k = 10 ** Math.max(-12, Math.min(12, d)); return (Math.sign(n) * Math.round(Number((Math.abs(n) * k).toPrecision(14)))) / k; };
      case "ABS": need(1); return () => Math.abs(num(v(0)));
      case "CONCATENATE": need(1, 99); return () => args.flatMap(cells).map(text).join("");
      case "LEN": need(1); return () => text(v(0)).length;
      case "UPPER": need(1); return () => text(v(0)).toUpperCase();
      case "LOWER": need(1); return () => text(v(0)).toLowerCase();
      case "TRIM": need(1); return () => text(v(0)).trim().replace(/ +/g, " ");
      default: need(0); return () => { const d = new Date(); return `${d.getMonth() + 1}/${d.getDate()}/${d.getFullYear()}`; }; // TODAY
    }
  };
  const go = compare();
  if (i < toks.length) throw new Bad("#ERROR!");
  return go();
}
// As Excel wants it: no =, commas between the parts (not inside words in quotes).
export const excelFormula = (f: string) => outside(f.slice(1), (x) => x.toUpperCase().replace(/;/g, ","));
// Would Excel read it too? (Used by the download: anything else goes in as its value.)
export function formulaOk(f: string): boolean {
  try { run(f, () => 1); return true; } catch (e) { return e instanceof Bad && (e.message === "#DIV/0!" || e.message === "#VALUE!"); }
}
// The value of every cell. Without formulas it's the same block back; rows without one keep their identity.
export function compute(m: string[][]): string[][] {
  if (!m.some((r) => r.some(isFormula))) return m;
  const memo = new Map<string, Val>();
  const busy = new Set<string>();
  // Every plain cell read once (null: a formula).
  const plain = m.map((row) => row.map((t): Val | null => (isFormula(t) ? null : t.trim() === "" ? "" : parseNum(t) ?? t)));
  const get: Get = (r, c) => {
    const p = plain[r]?.[c];
    if (p === undefined) return "";
    if (p !== null) return p;
    const t = m[r]![c]!;
    const k = `${r}:${c}`;
    const done = memo.get(k);
    if (done !== undefined) return done;
    if (busy.has(k) || busy.size > 1000) return "#LOOP!";
    busy.add(k);
    let v: Val;
    try { v = run(t, get); if (v === "") v = 0; } catch (e) { v = e instanceof Bad ? e.message : "#ERROR!"; }
    if (typeof v === "number" && !Number.isFinite(v)) v = "#VALUE!";
    busy.delete(k);
    memo.set(k, v);
    return v;
  };
  return m.map((row, r) => (row.some(isFormula) ? row.map((t, c) => { if (!isFormula(t)) return t; const v = get(r, c); return typeof v === "number" ? String(Number(v.toPrecision(12))) : v; }) : row));
}

// Cell names inside a formula, with an optional range end.
const REFS = /(?<![A-Z$])(\$?)([A-Z]{1,2})(\$?)([1-9]\d{0,3})(?![A-Z0-9(])(?::(\$?)([A-Z]{1,2})(\$?)([1-9]\d{0,3})(?![A-Z0-9(]))?/g;
type RefFn = (all: string, a1: string, c1: string, b1: string, r1: string, a2?: string, c2?: string, b2?: string, r2?: string) => string;
const eachRef = (f: string, fn: RefFn) => outside(f, (x) => x.toUpperCase().replace(REFS, fn as (...a: string[]) => string));
const colIdx = (s: string) => refOf(`${s}1`)[1];
const ref = (da: string, c: number, dr: string, r: number) => (c < 0 || r < 0 || c > 701 || r > 9998 ? "#REF!" : `${da}${colName(c)}${dr}${r + 1}`);
// A formula copied dr rows down and dc columns right.
export const moveRefs = (f: string, dr: number, dc: number): string =>
  eachRef(f, (_x, a1, c1, b1, r1, a2, c2, b2, r2) => {
    const one = (a: string, c: string, b: string, r: string) => ref(a, colIdx(c) + (a ? 0 : dc), b, +r - 1 + (b ? 0 : dr));
    if (!c2) return one(a1, c1, b1, r1);
    const p = one(a1, c1, b1, r1), q = one(a2!, c2, b2!, r2!);
    return p === "#REF!" || q === "#REF!" ? "#REF!" : `${p}:${q}`;
  });
// Formulas after n rows (or columns) go in (n > 0) or come out (n < 0) at `at`.
function adjust(f: string, axis: "r" | "c", at: number, n: number): string {
  const end = at - n; // first one after a removed block
  const first = (x: number) => (n > 0 ? (x >= at ? x + n : x) : x >= end ? x + n : x >= at ? at : x);
  const last = (x: number) => (n > 0 ? (x >= at ? x + n : x) : x >= end ? x + n : x >= at ? at - 1 : x);
  const gone = (x: number) => n < 0 && x >= at && x < end;
  return eachRef(f, (_x, a1, c1, b1, r1, a2, c2, b2, r2) => {
    const R = +r1 - 1, C = colIdx(c1);
    if (!c2) return gone(axis === "r" ? R : C) ? "#REF!" : axis === "r" ? ref(a1, C, b1, first(R)) : ref(a1, first(C), b1, R);
    const R2 = +r2! - 1, C2 = colIdx(c2);
    const lo = axis === "r" ? Math.min(R, R2) : Math.min(C, C2), hi = axis === "r" ? Math.max(R, R2) : Math.max(C, C2);
    const p = first(lo), q = last(hi);
    if (q < p) return "#REF!";
    return axis === "r" ? `${ref(a1, C, b1, p)}:${ref(a2!, C2, b2!, q)}` : `${ref(a1, p, b1, R)}:${ref(a2!, q, b2!, R2)}`;
  });
}
// Where row (or column) x goes when n of them starting at `from` are dropped in front of `to`.
const moved = (x: number, from: number, n: number, to: number) =>
  x >= from && x < from + n ? (to > from ? to - n : to) + x - from : to > from ? (x >= from + n && x < to ? x - n : x) : x >= to && x < from ? x + n : x;
function moveIn(f: string, axis: "r" | "c", from: number, n: number, to: number): string {
  const go = (x: number) => moved(x, from, n, to);
  return eachRef(f, (_x, a1, c1, b1, r1, a2, c2, b2, r2) => {
    const R = +r1 - 1, C = colIdx(c1);
    if (!c2) return axis === "r" ? ref(a1, C, b1, go(R)) : ref(a1, go(C), b1, R);
    const R2 = +r2! - 1, C2 = colIdx(c2);
    const lo = axis === "r" ? Math.min(R, R2) : Math.min(C, C2), hi = axis === "r" ? Math.max(R, R2) : Math.max(C, C2);
    // The range follows what stays in it; what was dragged clear of it is left out.
    let p = Infinity, q = -1, mp = Infinity, mq = -1;
    for (let x = lo; x <= hi; x++) {
      const y = go(x);
      if (x >= from && x < from + n) { mp = Math.min(mp, y); mq = Math.max(mq, y); } else { p = Math.min(p, y); q = Math.max(q, y); }
    }
    if (q < 0) { p = mp; q = mq; }
    else if (mq >= 0 && mp <= q + 1 && mq >= p - 1) { p = Math.min(p, mp); q = Math.max(q, mq); }
    return axis === "r" ? `${ref(a1, C, b1, p)}:${ref(a2!, C2, b2!, q)}` : `${ref(a1, p, b1, R)}:${ref(a2!, q, b2!, R2)}`;
  });
}

// ---------------------------------------------------------------------------
// Adding, removing and growing
// ---------------------------------------------------------------------------

const mapF = (m: string[][], fn: (t: string) => string) => m.map((row) => (row.some(isFormula) ? row.map((t) => (isFormula(t) ? fn(t) : t)) : row));
function shiftKeys<T>(o: Record<string, T>, axis: "r" | "c" | "only", at: number, n: number): Record<string, T> {
  const out: Record<string, T> = {};
  for (const [k, v] of Object.entries(o)) {
    const p = k.split(":").map(Number);
    const i = axis === "c" ? 1 : 0;
    const x = p[i]!;
    if (n < 0 && x >= at && x < at - n) continue;
    if (x >= at) p[i] = x + n;
    out[p.join(":")] = v;
  }
  return out;
}
export function insertRows(s: Sh, at: number, n: number): Sh {
  const m = mapF(s.m, (f) => adjust(f, "r", at, n));
  m.splice(at, 0, ...Array.from({ length: n }, () => (s.m[0] ?? []).map(() => "")));
  return { ...s, m, c: shiftKeys(s.c, "r", at, n), h: shiftKeys(s.h, "only", at, n) };
}
export function deleteRows(s: Sh, at: number, n: number): Sh {
  const m = s.m.filter((_, r) => r < at || r >= at + n);
  return { ...s, m: mapF(m, (f) => adjust(f, "r", at, -n)), c: shiftKeys(s.c, "r", at, -n), h: shiftKeys(s.h, "only", at, -n) };
}
export function insertCols(s: Sh, at: number, n: number): Sh {
  const m = mapF(s.m, (f) => adjust(f, "c", at, n)).map((row) => [...row.slice(0, at), ...Array.from({ length: n }, () => ""), ...row.slice(at)]);
  return { ...s, m, c: shiftKeys(s.c, "c", at, n), w: shiftKeys(s.w, "only", at, n) };
}
export function deleteCols(s: Sh, at: number, n: number): Sh {
  const m = s.m.map((row) => row.filter((_, c) => c < at || c >= at + n));
  return { ...s, m: mapF(m, (f) => adjust(f, "c", at, -n)), c: shiftKeys(s.c, "c", at, -n), w: shiftKeys(s.w, "only", at, -n) };
}
const moveKeys = <T,>(o: Record<string, T>, i: number, go: (x: number) => number): Record<string, T> =>
  Object.fromEntries(Object.entries(o).map(([k, v]) => { const p = k.split(":").map(Number); p[i] = go(p[i]!); return [p.join(":"), v]; }));
// n rows (or columns) from `from`, dropped in front of `to`. Looks, sizes and formulas go along.
export function moveRows(s: Sh, from: number, n: number, to: number): Sh {
  if (to >= from && to <= from + n) return s;
  const go = (x: number) => moved(x, from, n, to);
  const m: string[][] = [];
  mapF(s.m, (f) => moveIn(f, "r", from, n, to)).forEach((row, r) => (m[go(r)] = row));
  return { ...s, m, c: moveKeys(s.c, 0, go), h: moveKeys(s.h, 0, go) };
}
export function moveCols(s: Sh, from: number, n: number, to: number): Sh {
  if (to >= from && to <= from + n) return s;
  const go = (x: number) => moved(x, from, n, to);
  const m = mapF(s.m, (f) => moveIn(f, "c", from, n, to)).map((row) => { const out: string[] = []; row.forEach((t, c) => (out[go(c)] = t)); return out; });
  return { ...s, m, c: moveKeys(s.c, 1, go), w: moveKeys(s.w, 0, go) };
}
// What dragging the corner puts i places from the first of the picked cells (i can be before it): 1, 2 goes on to 3; a date
// goes on day by day; "Week 1" to "Week 2"; Mon to Tue; anything else repeats.
const RUNS = [["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"], ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"], MONTHS];
export function fillValue(src: string[], i: number): string {
  const n = src.length, again = src[((i % n) + n) % n]!;
  const step = (xs: number[], one: number): number | null => { if (n === 1) return one; const d = xs[1]! - xs[0]!; return xs.every((x, j) => !j || Math.abs(x - xs[j - 1]! - d) < 1e-9) ? d : null; };
  if (src.some((t) => !t.trim())) return again;
  if (src.every((t) => /^-?\d+(\.\d+)?$/.test(t.trim()) && parseNum(t) !== null)) {
    const xs = src.map((t) => parseNum(t)!), d = step(xs, 0);
    return d === null ? again : String(Number((xs[0]! + d * i).toPrecision(12)));
  }
  const days = src.map(dayNo);
  if (days.every((x) => x !== null)) {
    const d = step(days as number[], 1);
    if (d === null) return again;
    const x = new Date((days[0]! + d * i) * DAY), y = x.getUTCFullYear(), mo = x.getUTCMonth(), dd = x.getUTCDate(), two = (v: number) => String(v).padStart(2, "0");
    return /^\d{4}-/.test(src[0]!.trim()) ? `${y}-${two(mo + 1)}-${two(dd)}` : /^[A-Za-z]/.test(src[0]!.trim()) ? `${MONTHS[mo]} ${dd}, ${y}` : `${mo + 1}/${dd}/${y}`;
  }
  const names = RUNS.find((list) => src.every((t) => list.some((x) => x.toLowerCase() === t.trim().toLowerCase())));
  if (names) {
    const xs = src.map((t) => names.findIndex((x) => x.toLowerCase() === t.trim().toLowerCase())), d = step(xs, 1);
    if (d !== null) return names[(((xs[0]! + d * i) % names.length) + names.length) % names.length]!;
  }
  const parts = src.map((t) => /^([\s\S]*\D)(\d{1,6})$/.exec(t));
  if (parts.every((x) => x && x[1] === parts[0]![1])) {
    const d = step(parts.map((x) => +x![2]!), 1), v = d === null ? -1 : +parts[0]![2]! + d * i;
    if (v >= 0) return parts[0]![1]! + v;
  }
  return again;
}
export function grow(s: Sh, rows: number, cols: number): Sh {
  const w = Math.max(cols, s.m[0]?.length ?? 0);
  if (s.m.length >= rows && (s.m[0]?.length ?? 0) >= cols) return s;
  const wide = s.m.map((r) => (r.length === w ? r : [...r, ...Array.from({ length: w - r.length }, () => "")]));
  while (wide.length < rows) wide.push(Array.from({ length: w }, () => ""));
  return { ...s, m: wide };
}
// Rows put in order by one column. Row 0 (the column names) never moves; empty cells go last.
export function sortRows(s: Sh, from: number, to: number, col: number, down: boolean): Sh {
  const v = compute(s.m);
  const key = (r: number): [number, number | string] => {
    const t = (v[r]![col] ?? "").trim();
    if (!t) return [9, ""];
    const n = parseNum(t);
    if (n !== null) return [0, n];
    const d = parseDate(t);
    return d ? [1, d[0] * 10000 + d[1] * 100 + d[2]] : [2, t];
  };
  const order = Array.from({ length: to - from + 1 }, (_, i) => from + i).map((r) => ({ r, k: key(r) }));
  order.sort((a, b) => {
    if (a.k[0] === 9 || b.k[0] === 9) return a.k[0] - b.k[0] || a.r - b.r;
    const x = a.k[0] !== b.k[0] ? a.k[0] - b.k[0] : typeof a.k[1] === "number" ? a.k[1] - (b.k[1] as number) : String(a.k[1]).localeCompare(String(b.k[1]), "en", { numeric: true, sensitivity: "base" });
    return (down ? -x : x) || a.r - b.r;
  });
  const m = [...s.m];
  const at = new Map<number, number>();
  order.forEach(({ r }, i) => {
    const to2 = from + i;
    at.set(r, to2);
    m[to2] = r === to2 ? s.m[r]! : s.m[r]!.map((t) => (isFormula(t) ? moveRefs(t, to2 - r, 0) : t));
  });
  const remap = <T,>(o: Record<string, T>) => Object.fromEntries(Object.entries(o).map(([k, x]) => { const [r, ...rest] = k.split(":"); return [[at.get(+r!) ?? r, ...rest].join(":"), x]; }));
  return { ...s, m, c: remap(s.c), h: remap(s.h) };
}

// ---------------------------------------------------------------------------
// The server's check
// ---------------------------------------------------------------------------

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const MAX_LISTS = 60;
export const MAX_CHOICES = 50;
export const cleanChoices = (raw: unknown): string[] => [...new Set((Array.isArray(raw) ? raw : []).map((x) => String(x ?? "").trim().slice(0, 120)).filter(Boolean))].slice(0, MAX_CHOICES);
// The place of this dropdown list in the sheet, adding it if it's new (over one that no cell uses any more, if there is one).
export function listFor(s: Sh, choices: string[]): [Sh, number] | null {
  const o = s.o ?? [], key = JSON.stringify(choices);
  const at = o.findIndex((x) => JSON.stringify(x) === key);
  if (at >= 0) return [s, at];
  const used = new Set(Object.values(s.c).map((f) => f.dd));
  const free = o.findIndex((_, i) => !used.has(i)), i = free >= 0 ? free : o.length;
  if (i >= MAX_LISTS) return null;
  const next = [...o];
  next[i] = choices;
  return [{ ...s, o: next }, i];
}
function cleanFmt(raw: unknown, lists: number): CellFmt | null {
  const o = obj(raw);
  const f: CellFmt = {};
  for (const k of ["b", "i", "u", "s", "w", "cb"] as const) if (o[k]) f[k] = 1;
  if (typeof o.tc === "string" && Object.hasOwn(TEXT_COLORS, o.tc)) f.tc = o.tc;
  if (typeof o.bg === "string" && Object.hasOwn(FILL_COLORS, o.bg)) f.bg = o.bg;
  if (o.al === "l" || o.al === "c" || o.al === "r") f.al = o.al;
  if (o.nf === "n" || o.nf === "p" || o.nf === "u" || o.nf === "d") f.nf = o.nf;
  if (Number.isInteger(o.d) && (o.d as number) >= 0 && (o.d as number) <= 6) f.d = o.d as number;
  if (!f.cb && Number.isInteger(o.dd) && (o.dd as number) >= 0 && (o.dd as number) < lists) f.dd = o.dd as number;
  return Object.keys(f).length ? f : null;
}
function cleanSizes(raw: unknown, count: number, min: number, max: number) {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(obj(raw))) if (/^\d{1,3}$/.test(k) && +k < count && typeof v === "number" && Number.isFinite(v)) out[+k] = Math.round(Math.max(min, Math.min(max, v)));
  return out;
}
const FORMULA_CHARS = /^=[A-Z0-9+\-*/().,;:%$#!?_ \t\n&^<>="'[\]{}|@~]*$/i;
// Only known cell looks, sizes and formulas stay. Text that doesn't fit the limits is clipped.
export function cleanSheet(raw: unknown, max: SheetLimits): SheetData {
  const o = obj(raw);
  const txt = (x: unknown, n: number) => String(x ?? "").slice(0, n);
  const cols = (Array.isArray(o.cols) ? o.cols : []).slice(0, max.cols).map((c) => txt(c, max.head));
  const rows = (Array.isArray(o.rows) ? o.rows : []).slice(0, max.rows).map((r) => cols.map((_, i) => txt(Array.isArray(r) ? r[i] : "", max.cell)));
  if (!o.fmt) return { cols, rows };
  const q = obj(o.fmt);
  const keyOk = (k: string) => { const p = /^(0|[1-9]\d{0,2}):(0|[1-9]\d?)$/.exec(k); return !!p && +p[1]! <= rows.length && +p[2]! < cols.length; };
  const lists = (Array.isArray(q.o) ? q.o : []).slice(0, MAX_LISTS).map(cleanChoices);
  const c: Record<string, CellFmt> = {};
  for (const [k, v] of Object.entries(obj(q.c))) { const f = keyOk(k) ? cleanFmt(v, lists.length) : null; if (f) c[k] = f; }
  const f: Record<string, [string, string]> = {};
  let count = 0;
  for (const [k, v] of Object.entries(obj(q.f))) {
    if (!keyOk(k) || !Array.isArray(v) || typeof v[0] !== "string" || typeof v[1] !== "string" || count >= MAX_FORMULAS) continue;
    if (!isFormula(v[0]) || v[0].length > MAX_FORMULA || !FORMULA_CHARS.test(v[0].replace(/"(?:[^"]|"")*"/g, '""'))) continue;
    f[k] = [v[0], v[1].slice(0, max.cell)];
    count++;
  }
  const w = cleanSizes(q.w, cols.length, 40, 600);
  const h = cleanSizes(q.h, rows.length + 1, 22, 400);
  const has = (x: object) => Object.keys(x).length > 0;
  const fmt: SheetFmt = { ...(has(c) ? { c } : {}), ...(has(f) ? { f } : {}), ...(has(w) ? { w } : {}), ...(has(h) ? { h } : {}), ...(Object.values(c).some((x) => x.dd !== undefined) ? { o: lists } : {}) };
  return has(fmt) ? { cols, rows, fmt: { ...fmt, n: Number.isInteger(q.n) ? (q.n as number) : rows.length } } : { cols, rows };
}
// A save: checked, and every formula worked out again here. prev: the saved copy. A screen that doesn't know about cell
// looks (the phone app's plan) may take out one row or column; the looks move along with the rest.
export function saveSheet(raw: unknown, max: SheetLimits, prev?: SheetData): SheetData {
  let g = cleanSheet(raw, max);
  if (prev?.fmt) {
    const same = (a: string[][], b: string[][]) => a.length === b.length && a.every((r, i) => r.length === b[i]!.length && r.every((t, j) => t === b[i]![j]));
    const A = [prev.cols, ...prev.rows], B = [g.cols, ...g.rows];
    const base = cleanSheet(prev, max);
    let cand: Sh | null = null;
    if (g.fmt && g.fmt.n === prev.rows.length && B.length === A.length - 1) {
      let i = 1;
      while (i < B.length && same([A[i]!], [B[i]!])) i++;
      cand = deleteRows(toSheet(base), i, 1);
    } else if (!g.fmt && A.length === B.length && g.cols.length === prev.cols.length - 1) {
      let j = 0;
      while (j < g.cols.length && A.every((r, i) => r[j] === B[i]![j])) j++;
      cand = deleteCols(toSheet(base), j, 1);
    }
    if (cand) {
      // The formulas' new values aren't in what was sent, so keep the sent text everywhere else.
      const m = cand.m.map((row, r) => row.map((t, c) => (isFormula(t) ? t : B[r]?.[c] ?? "")));
      g = cleanSheet(fromSheet({ ...cand, m }), max);
    }
  }
  if (!g.fmt) return g;
  return cleanSheet(fromSheet(toSheet(g)), max);
}
// The sheet as it reads: every value in its number format, with the column names first.
export function shownRows(g: SheetData): string[][] {
  return [g.cols, ...g.rows].map((row, r) => row.map((t, c) => { const f = g.fmt?.c?.[`${r}:${c}`]; return f?.cb && r ? (t === "TRUE" ? "Yes" : t && t !== "FALSE" ? t : row.some((x) => x && x !== "FALSE" && x !== t) ? "No" : "") : show(t, f); }));
}

// ---------------------------------------------------------------------------
// Copying to and from Excel and Google Sheets
// ---------------------------------------------------------------------------

export const toTsv = (rows: string[][]) => rows.map((r) => r.map((t) => (/[\t\n"]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t)).join("\t")).join("\n");
export function fromTsv(text: string): string[][] {
  const t = text.replace(/\r\n?/g, "\n").replace(/\n$/, "");
  const rows: string[][] = [[]];
  let i = 0;
  for (;;) {
    let cell = "";
    if (t[i] === '"') {
      // A quoted cell (it has a line break, a tab or a quote in it). Not closed properly: take it as typed.
      let j = i + 1, out = "";
      for (; j < t.length; j++) { if (t[j] === '"') { if (t[j + 1] === '"') { out += '"'; j++; } else break; } else out += t[j]; }
      if (j < t.length && (j + 1 === t.length || t[j + 1] === "\t" || t[j + 1] === "\n")) { cell = out; i = j + 1; }
      else { const e = t.slice(i).search(/[\t\n]/); const at = e < 0 ? t.length : i + e; cell = t.slice(i, at); i = at; }
    } else { const e = t.slice(i).search(/[\t\n]/); const at = e < 0 ? t.length : i + e; cell = t.slice(i, at); i = at; }
    rows[rows.length - 1]!.push(cell);
    if (i >= t.length) return rows;
    if (t[i] === "\n") rows.push([]);
    i++;
  }
}

// ---------------------------------------------------------------------------
// Earlier Saves
// ---------------------------------------------------------------------------

export const sheetSize = (g: SheetData) => {
  let cells = 0, chars = 0;
  for (const r of [g.cols, ...g.rows]) for (const t of r) if (t.trim()) { cells++; chars += t.length; }
  return { cells, chars };
};
// The same sheet? (The database doesn't keep the order of fmt's keys.)
const ordered = (x: unknown): unknown =>
  Array.isArray(x) ? x.map(ordered) : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).sort(([p], [q]) => (p < q ? -1 : 1)).map(([k, y]) => [k, ordered(y)])) : x;
export const sameSheet = (a: SheetData, b: SheetData) =>
  JSON.stringify([a.cols, a.rows, ordered(a.fmt ?? null)]) === JSON.stringify([b.cols, b.rows, ordered(b.fmt ?? null)]);
// More than half went at once (deleted by mistake, say): the fuller sheet stays as its own save.
export const sheetCutShort = (was: SheetData, now: SheetData) => {
  const a = sheetSize(was), b = sheetSize(now), rows = (g: SheetData) => sheetSize({ cols: [], rows: g.rows }).cells;
  const n = rows(was);
  return (a.cells >= 4 && b.cells < a.cells / 2) || (n >= 4 && rows(now) < n / 2) || (a.chars > 200 && b.chars < a.chars / 2);
};
// Cells that differ, formulas and all, by place. looks: only colors, formats or sizes changed.
export function sheetChanges(was: SheetData, now: SheetData): { cells: { at: string; was: string; now: string }[]; looks: boolean } {
  const A = toSheet(was).m, B = toSheet(now).m;
  const cells: { at: string; was: string; now: string }[] = [];
  for (let r = 0; r < Math.max(A.length, B.length); r++)
    for (let c = 0; c < Math.max(A[r]?.length ?? 0, B[r]?.length ?? 0); c++) {
      const x = A[r]?.[c] ?? "", y = B[r]?.[c] ?? "";
      if (x !== y) cells.push({ at: cellName(r, c), was: x, now: y });
    }
  return { cells, looks: !cells.length && !sameSheet(was, now) };
}
