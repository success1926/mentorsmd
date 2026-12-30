// The formulas behind the sheets (Dec 29): Google Sheets' own functions, whole columns (A:A), other tabs (Budget!A1),
// named ranges, and results that fill several cells (UNIQUE, FILTER, SORT). No imports, so the phone app can use it.
//
// A value is a number or text. Yes and no are "TRUE" and "FALSE"; dates and times are text people can read (1/5/2026,
// 3:30 PM, 2:30:00) and count as numbers when a formula does math with them. Errors are text that starts with #.

export type Val = number | string;
export type Arr = Val[][];
export type V = Val | Arr;
type End = { dc: string; c: number; dr: string; r: number }; // c or r is -1 in a whole row or column
export type Ref = { p: string; a: End; z: End | null };
import { findMatch, type Pattern, readPattern, swapMatches } from "./regex";
type Ctx = { get: (tab: number, r: number, c: number) => Val; tab: number; tabs: string[]; size: (tab: number) => [number, number]; names: Record<string, string>; at: [number, number]; formula: (tab: number, r: number, c: number) => boolean; blocks?: Map<string, Arr> };
type Node = { f: (x: Ctx) => V; ref?: Ref };

export class Bad extends Error {}
export const ROWS = 2000, COLS = 60; // the biggest a tab can get
export const colName = (i: number): string => (i < 26 ? String.fromCharCode(65 + i) : String.fromCharCode(64 + Math.floor(i / 26)) + String.fromCharCode(65 + (i % 26)));
export const cellName = (r: number, c: number) => `${colName(c)}${r + 1}`;
export const colIdx = (s: string) => { let c = 0; for (const ch of s.toUpperCase()) c = c * 26 + ch.charCodeAt(0) - 64; return c - 1; };
export const isFormula = (t: string) => t.length > 1 && t[0] === "=";
export const isErr = (t: Val) => typeof t === "string" && t[0] === "#" && /^#(REF!|DIV\/0!|VALUE!|NAME\?|ERROR!|LOOP!|N\/A|NUM!)$/.test(t);

// ---------------------------------------------------------------------------
// Numbers, dates and times
// ---------------------------------------------------------------------------

const NUM = /^([-+]?)(\$?)([-+]?)(\d{1,3}(?:,\d{3})+|\d*)(\.\d*)?(?:E([-+]?\d{1,3}))?(%?)$/i;
export function parseNum(t: string): number | null {
  let x = t.trim();
  if (/^\(\$?[\d,.]+\)$/.test(x)) x = `-${x.slice(1, -1)}`; // ($5) is minus five
  const k = /\d/.test(x) ? NUM.exec(x) : null;
  if (!k || (k[3] && (k[1] || !k[2]))) return null;
  const whole = k[4]!.replace(/,/g, "");
  // 02139 is a ZIP code, and 16+ digits is an ID.
  if ((whole.length > 1 && whole[0] === "0") || whole.length > 15) return null;
  if (!whole && !(k[5] && k[5].length > 1)) return null;
  const n = Number(`${whole || "0"}${k[5] === "." ? "" : k[5] ?? ""}${k[6] ? `e${k[6]}` : ""}`) * (k[1] === "-" || k[3] === "-" ? -1 : 1);
  return k[7] ? n / 100 : n;
}
export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const monthOf = (w: string) => { const x = w.toLowerCase(); return x === "sept" ? 9 : MONTHS_LONG.findIndex((m) => x === m.toLowerCase() || x === m.slice(0, 3).toLowerCase()) + 1; };
export function parseDate(t: string): [number, number, number] | null {
  const x = t.trim();
  if (x.length < 6 || x.length > 20) return null;
  let y = 0, mo = 0, d = 0;
  let k: RegExpExecArray | null;
  if ((k = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(x))) [y, mo, d] = [+k[1]!, +k[2]!, +k[3]!];
  else if ((k = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4}|\d{2})$/.exec(x))) [mo, d, y] = [+k[1]!, +k[2]!, +k[3]! < 100 ? 2000 + +k[3]! : +k[3]!];
  else if ((k = /^([A-Za-z]{3,9})\.? (\d{1,2}),? (\d{4})$/.exec(x))) [mo, d, y] = [monthOf(k[1]!), +k[2]!, +k[3]!];
  else if ((k = /^(\d{1,2})[ -]([A-Za-z]{3,9})[ -](\d{4})$/.exec(x))) [mo, d, y] = [monthOf(k[2]!), +k[1]!, +k[3]!];
  else return null;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return mo >= 1 && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d ? [y, mo, d] : null;
}
const DAY = 86400000;
export const dayNo = (t: string): number | null => { const d = parseDate(t); return d ? Date.UTC(d[0], d[1] - 1, d[2]) / DAY : null; };
const EPOCH = 25569; // a date as a number, as every spreadsheet counts: days since Dec 30, 1899
const TIME = /^(\d{1,3}):([0-5]\d)(?::([0-5]\d)(?:\.\d+)?)?\s*(?:([AP])\.?M\.?)?$/i;
function timeOf(t: string): { n: number; clock: boolean } | null {
  const k = TIME.exec(t.trim());
  if (!k) return null;
  let h = +k[1]!;
  if (k[4]) { if (h < 1 || h > 12) return null; h = (h % 12) + (k[4].toUpperCase() === "P" ? 12 : 0); }
  return { n: (h * 3600 + +k[2]! * 60 + +(k[3] ?? 0)) / 86400, clock: !!k[4] };
}
// A date, a time, or both, as a number. kind: d date, t time of day, u how long, z date and time.
export type Moment = { n: number; kind: "d" | "t" | "u" | "z" };
export function momentOf(t: string): Moment | null {
  if (!/\d/.test(t) || t.length > 32) return null;
  const d = dayNo(t);
  if (d !== null) return { n: d + EPOCH, kind: "d" };
  const only = timeOf(t);
  if (only) return { n: only.n, kind: only.clock ? "t" : "u" };
  const at = /^(.+?),? (\d{1,2}:\d{2}.*)$/.exec(t.trim());
  if (!at) return null;
  const a = dayNo(at[1]!), b = timeOf(at[2]!);
  return a !== null && b && b.n < 1 ? { n: a + EPOCH + b.n, kind: "z" } : null;
}
const two = (n: number) => String(n).padStart(2, "0");
const partsOf = (n: number) => {
  let day = Math.floor(n), s = Math.round((n - day) * 86400);
  if (s >= 86400) { day++; s = 0; }
  const d = new Date((day - EPOCH) * DAY);
  return { y: d.getUTCFullYear(), mo: d.getUTCMonth() + 1, d: d.getUTCDate(), wd: d.getUTCDay(), h: Math.floor(s / 3600), mi: Math.floor(s / 60) % 60, s: s % 60 };
};
export function momentText(n: number, kind: Moment["kind"]): string {
  if (!Number.isFinite(n) || Math.abs(n) > 2958465) throw new Bad("#NUM!");
  if (kind === "u") { const s = Math.round(Math.abs(n) * 86400); return `${n < 0 && s ? "-" : ""}${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`; }
  const p = partsOf(n), clock = `${p.h % 12 || 12}:${two(p.mi)}${p.s ? `:${two(p.s)}` : ""} ${p.h < 12 ? "AM" : "PM"}`;
  return kind === "t" ? clock : `${p.mo}/${p.d}/${p.y}${kind === "z" ? ` ${clock}` : ""}`;
}
const dayText = (n: number) => momentText(Math.floor(n), "d");

// A number or date in a pattern, as TEXT() and Custom Format write it: 0.00, $#,##0, 0%, m/d/yyyy, h:mm am/pm.
export function pattern(v: Val, pat: string): string {
  const n = typeof v === "number" ? v : parseNum(v) ?? momentOf(v)?.n ?? null;
  const parts = pat.split(/;(?=(?:[^"]*"[^"]*")*[^"]*$)/);
  if (n === null) return parts[3] !== undefined ? parts[3].replace(/"/g, "").replace("@", String(v)) : String(v);
  const bare = pat.replace(/"[^"]*"|\\./g, "");
  if (/[ymdhs]/i.test(bare) && !/[0#]/.test(bare)) {
    const p = partsOf(n), ap = /am\/pm|a\/p/i.test(bare);
    let after = false; // m after an hour is minutes
    return pat.replace(/"([^"]*)"|\\(.)|\[h+\]|y+|m+|d+|h+|s+|am\/pm|a\/p/gi, (w, q?: string, one?: string) => {
      if (q !== undefined || one !== undefined) return q ?? one!;
      const k = w[0]!.toLowerCase(), l = w.length;
      if (k === "[") { after = true; return String(Math.floor(n * 24 + 1e-9)); }
      if (k === "y") return l <= 2 ? two(p.y % 100) : String(p.y);
      if (k === "d") return l === 1 ? String(p.d) : l === 2 ? two(p.d) : l === 3 ? DAYS[p.wd]!.slice(0, 3) : DAYS[p.wd]!;
      if (k === "h") { after = true; const h = ap ? p.h % 12 || 12 : p.h; return l === 1 ? String(h) : two(h); }
      if (k === "s") return l === 1 ? String(p.s) : two(p.s);
      if (k === "a") return w.length > 3 ? (p.h < 12 ? "AM" : "PM") : p.h < 12 ? "A" : "P";
      if (after && l <= 2) { after = false; return l === 1 ? String(p.mi) : two(p.mi); }
      return l === 1 ? String(p.mo) : l === 2 ? two(p.mo) : l === 3 ? MONTHS[p.mo - 1]! : l === 5 ? MONTHS[p.mo - 1]![0]! : MONTHS_LONG[p.mo - 1]!;
    });
  }
  const at = n < 0 && parts[1] !== undefined ? 1 : n === 0 && parts[2] !== undefined ? 2 : 0, use = parts[at]!;
  const hold: string[] = [];
  const f = use.replace(/"([^"]*)"|\\(.)/g, (_w, q?: string, one?: string) => { hold.push(q ?? one!); return `\u0001${hold.length - 1}\u0002`; }).replace(/\[[^\]]*\]/g, "");
  const back = (x: string) => x.replace(/\u0001(\d+)\u0002/g, (_w, i: string) => hold[+i]!);
  const k = /[#0?][#0?,]*(?:\.[#0?]*,*)?(?:E\+0+)?|\.[#0?]+,*/i.exec(f.replace(/\u0001\d+\u0002/g, (w) => "\u0003".repeat(w.length)));
  if (!k) return back(f);
  const core = k[0], pct = f.split("%").length - 1;
  let x = Math.abs(n) * 100 ** pct;
  let body: string;
  if (/E\+/i.test(core)) {
    const d = (/\.([0#]*)/.exec(core)?.[1] ?? "").length, [m, e] = x.toExponential(d).split("e") as [string, string];
    body = `${m}E${e[0]}${e.slice(1).padStart(2, "0")}`;
  } else {
    const thousands = /,+$/.exec(core)?.[0].length ?? 0;
    const [whole = "", dec = ""] = core.replace(/,+$/, "").split(".") as [string, string?];
    x /= 1000 ** thousands;
    const least = (dec.match(/0/g) ?? []).length, min = (whole.replace(/,/g, "").match(/0/g) ?? []).length;
    let [a = "0", b = ""] = roundTo(x, dec.length).toFixed(Math.min(20, dec.length)).split(".") as [string, string?];
    while (b.length > least && b.endsWith("0")) b = b.slice(0, -1);
    if (a === "0" && !min) a = "";
    a = a.padStart(min, "0");
    if (whole.includes(",")) a = a.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    body = a + (b || (core.includes(".") && !dec) ? `.${b}` : "");
  }
  return back(`${n < 0 && !at ? "-" : ""}${f.slice(0, k.index)}${body}${f.slice(k.index + core.length)}`);
}
const roundTo = (n: number, d: number) => { const k = 10 ** Math.max(-12, Math.min(12, d)); return (Math.sign(n) * Math.round(Number((Math.abs(n) * k).toPrecision(14)))) / k; };

// ---------------------------------------------------------------------------
// Reading values
// ---------------------------------------------------------------------------

const yes = (b: boolean) => (b ? "TRUE" : "FALSE");
function num(v: Val): number {
  if (typeof v === "number") return v;
  if (v === "" || v === "FALSE") return 0;
  if (v === "TRUE") return 1;
  if (isErr(v)) throw new Bad(v);
  const n = parseNum(v) ?? momentOf(v)?.n;
  if (n === undefined || n === null) throw new Bad("#VALUE!");
  return n;
}
export const plainNum = (n: number) => String(Number(n.toPrecision(12)));
const text = (v: Val): string => { if (isErr(v)) throw new Bad(v as string); return typeof v === "number" ? plainNum(v) : v; };
function truth(v: Val): boolean {
  if (v === "TRUE") return true;
  return num(v) !== 0;
}
function order(a: Val, b: Val): number {
  text(a); text(b);
  if (typeof a === "number" && b === "") b = 0;
  if (typeof b === "number" && a === "") a = 0;
  if (typeof a === "number" && typeof b === "number") { const d = a - b; return Math.abs(d) < 1e-12 * Math.max(1, Math.abs(a)) ? 0 : d; }
  const x = typeof a === "number" ? a : momentOf(a)?.n, y = typeof b === "number" ? b : momentOf(b)?.n;
  if (x !== undefined && y !== undefined) return x - y;
  if (typeof a === "string" && typeof b === "string") return a.localeCompare(b, "en", { sensitivity: "accent" });
  return typeof a === "number" ? -1 : 1; // numbers come before words
}
const holds = (op: string, d: number) => (op === "=" ? d === 0 : op === "<>" ? d !== 0 : op === "<" ? d < 0 : op === ">" ? d > 0 : op === "<=" ? d <= 0 : d >= 0);
// "Dr*" and "?at", without a regular expression (a long one could hang the page). ~* is a real star.
function glob(pat: string, t: string): boolean {
  const p: (string | 0 | 1)[] = [];
  for (let i = 0; i < pat.length; i++) { const ch = pat[i]!; if (ch === "~" && /[*?~]/.test(pat[i + 1] ?? "")) p.push(pat[++i]!.toLowerCase()); else p.push(ch === "*" ? 1 : ch === "?" ? 0 : ch.toLowerCase()); }
  const s = t.toLowerCase();
  let i = 0, j = 0, star = -1, from = 0;
  while (i < s.length) {
    if (j < p.length && p[j] !== 1 && (p[j] === 0 || p[j] === s[i])) { i++; j++; }
    else if (p[j] === 1) { star = j++; from = i; }
    else if (star >= 0) { j = star + 1; i = ++from; }
    else return false;
  }
  while (p[j] === 1) j++;
  return j === p.length;
}
// What COUNTIF and SUMIF look for: 5, "Done", ">=5", "Dr*".
function test(want: Val): (v: Val) => boolean {
  if (typeof want === "number") return (v) => (typeof v === "number" ? v === want : v !== "" && momentOf(v)?.n === want);
  const k = /^(<=|>=|<>|=|<|>)?([\s\S]*)$/.exec(want)!;
  const op = k[1] ?? "=", rest = k[2]!;
  const n = parseNum(rest);
  if (n !== null) return (v) => (typeof v === "number" ? holds(op, v - n) : op === "<>");
  if ((op === "=" || op === "<>") && /[*?]/.test(rest)) return (v) => (typeof v === "string" && v !== "" && glob(rest, v)) === (op === "=");
  if (op === "=" || op === "<>") return (v) => (typeof v === "string" && !isErr(v) && order(v, rest) === 0) === (op === "=");
  const day = momentOf(rest) !== null;
  return (v) => typeof v === "string" && v !== "" && !isErr(v) && (momentOf(v) !== null) === day && holds(op, order(v, rest));
}

// Which cells a rule means: filters by condition, conditional formatting and data validation share these.
export const RULES: Record<string, { label: string; need: 0 | 1 | 2; kind?: "date" }> = {
  empty: { label: "Is Empty", need: 0 }, full: { label: "Is Not Empty", need: 0 },
  has: { label: "Text Contains", need: 1 }, hasnot: { label: "Text Does Not Contain", need: 1 }, starts: { label: "Text Starts With", need: 1 }, ends: { label: "Text Ends With", need: 1 }, is: { label: "Text Is Exactly", need: 1 },
  dis: { label: "Date Is", need: 1, kind: "date" }, dbefore: { label: "Date Is Before", need: 1, kind: "date" }, dafter: { label: "Date Is After", need: 1, kind: "date" },
  gt: { label: "Greater Than", need: 1 }, ge: { label: "Greater Than or Equal To", need: 1 }, lt: { label: "Less Than", need: 1 }, le: { label: "Less Than or Equal To", need: 1 }, eq: { label: "Is Equal To", need: 1 }, ne: { label: "Is Not Equal To", need: 1 },
  btw: { label: "Is Between", need: 2 }, nbtw: { label: "Is Not Between", need: 2 },
};
const dayWord = (t: string) => { const x = t.trim().toLowerCase(), d = new Date(), now = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY + EPOCH; return x === "today" ? now : x === "tomorrow" ? now + 1 : x === "yesterday" ? now - 1 : momentOf(t)?.n ?? null; };
export function passes(op: string, a: string, z: string, t: string): boolean {
  const v = t.trim(), low = v.toLowerCase(), want = a.trim().toLowerCase();
  switch (op) {
    case "empty": return !v; case "full": return !!v;
    case "has": return !!want && low.includes(want); case "hasnot": return !low.includes(want); case "starts": return !!want && low.startsWith(want); case "ends": return !!want && low.endsWith(want); case "is": return low === want;
  }
  if (!v) return op === "ne" || op === "nbtw";
  if (op[0] === "d") { const x = momentOf(v), y = dayWord(a); if (!x || x.kind === "t" || x.kind === "u" || y === null) return false; const d = Math.floor(x.n) - Math.floor(y); return op === "dis" ? d === 0 : op === "dbefore" ? d < 0 : d > 0; }
  const n = parseNum(v) ?? momentOf(v)?.n ?? null, x = parseNum(a) ?? momentOf(a)?.n ?? null, y = parseNum(z) ?? momentOf(z)?.n ?? null;
  if (n === null || x === null) return op === "eq" ? low === want : op === "ne" ? low !== want : false;
  switch (op) {
    case "gt": return n > x; case "ge": return n >= x; case "lt": return n < x; case "le": return n <= x; case "eq": return n === x; case "ne": return n !== x;
    case "btw": case "nbtw": return y !== null && (n >= Math.min(x, y) && n <= Math.max(x, y)) === (op === "btw");
  }
  return false;
}

// ---------------------------------------------------------------------------
// The functions
// ---------------------------------------------------------------------------

const flat = (v: V): Val[] => (Array.isArray(v) ? v.flat() : [v]);
const one = (v: V): Val => (Array.isArray(v) ? v[0]?.[0] ?? "" : v);
const arr = (v: V): Arr => (Array.isArray(v) ? v : [[v]]);
const width = (a: Arr) => a[0]?.length ?? 0;
const full = (a: Arr): Arr => { if (!a.length || !width(a)) throw new Bad("#N/A"); return a; };
const flip = (a: Arr): Arr => Array.from({ length: width(a) }, (_, c) => a.map((r) => r[c] ?? ""));
// The same work on every cell when one of the parts is a block of cells.
function each(args: V[], fn: (...v: Val[]) => Val): V {
  if (!args.some(Array.isArray)) return fn(...(args as Val[]));
  const as = args.map((a) => (Array.isArray(a) ? a : null));
  const h = Math.max(...as.map((a) => a?.length ?? 1)), w = Math.max(...as.map((a) => (a ? width(a) : 1)));
  if (h * w > 60000) throw new Bad("#ERROR!");
  spend(h * w);
  return Array.from({ length: h }, (_, r) => Array.from({ length: w }, (_x, c) => {
    try { return fn(...args.map((v, i) => { const a = as[i]; return a ? a[a.length === 1 ? 0 : r]?.[width(a) === 1 ? 0 : c] ?? "#N/A" : (v as Val); })); } catch (e) { if (e instanceof Bad) return e.message; throw e; }
  }));
}
// The numbers in cells (words are skipped) and in what was typed (words are an error). When there are only dates or
// times, those are used, and `back` turns the answer into one again.
function nums(args: V[]): { xs: number[]; back: (n: number) => Val; kind?: Moment["kind"] } {
  const xs: number[] = [], ms: Moment[] = [];
  for (const a of args) {
    if (!Array.isArray(a)) { if (typeof a === "string" && a !== "" && a !== "TRUE" && a !== "FALSE" && momentOf(a) && parseNum(a) === null) ms.push(momentOf(a)!); else xs.push(num(a)); continue; }
    for (const row of a) for (const v of row) {
      if (typeof v === "number") xs.push(v);
      else if (v !== "") { if (isErr(v)) throw new Bad(v); if (!xs.length) { const m = momentOf(v); if (m) ms.push(m); } }
    }
  }
  if (xs.length || !ms.length) return { xs, back: (n) => n };
  const kind = ms.every((m) => m.kind === ms[0]!.kind) ? ms[0]!.kind : "z";
  return { xs: ms.map((m) => m.n), kind, back: (n) => momentText(kind === "d" ? Math.floor(n) : n, kind) };
}
const total = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const mean = (xs: number[]) => { if (!xs.length) throw new Bad("#DIV/0!"); return total(xs) / xs.length; };
const variance = (xs: number[], less: 0 | 1) => { if (xs.length <= less) throw new Bad("#DIV/0!"); const m = mean(xs); return total(xs.map((x) => (x - m) ** 2)) / (xs.length - less); };
const median = (list: number[]) => { const xs = [...list].sort((a, b) => a - b), m = xs.length >> 1; if (!xs.length) throw new Bad("#NUM!"); return xs.length % 2 ? xs[m]! : (xs[m - 1]! + xs[m]!) / 2; };
const percentile = (list: number[], p: number) => { const xs = [...list].sort((a, b) => a - b); if (!xs.length || p < 0 || p > 1) throw new Bad("#NUM!"); const i = p * (xs.length - 1), a = Math.floor(i); return xs[a]! + ((xs[a + 1] ?? xs[a]!) - xs[a]!) * (i - a); };
const sumOf = (args: V[]): Val => { const n = nums(args); return n.kind && n.kind !== "u" && n.kind !== "t" ? 0 : n.kind ? momentText(total(n.xs), "u") : total(n.xs); };
// The places where every test holds: COUNTIFS(A2:A9, "Done", B2:B9, ">5").
function matching(pairs: V[], like?: Arr): boolean[] {
  const h = (like ?? arr(pairs[0]!)).length, w = width(like ?? arr(pairs[0]!));
  const ok = Array.from({ length: h * w }, () => true);
  if (!pairs.length || pairs.length % 2) throw new Bad("#N/A");
  for (let i = 0; i < pairs.length; i += 2) {
    const a = arr(pairs[i]!), is = test(one(pairs[i + 1]!));
    if (a.length !== h || width(a) !== w) throw new Bad("#VALUE!");
    a.forEach((row, r) => row.forEach((v, c) => { if (!is(v)) ok[r * w + c] = false; }));
  }
  return ok;
}
const pickNums = (a: Arr, ok: boolean[]) => flat(a).filter((v, i) => ok[i] && (typeof v === "number" || isErr(v))).map(num);
// SUMIF's sum range starts where it says and takes the shape of the range that's tested.
const besides = (nodes: Node[], x: Ctx, a: Arr): Arr => { const n = nodes[2]; if (!n) return a; if (n.ref) { const b = boxOf(n.ref, x); return block(x, b.tab, b.r1, b.c1, b.r1 + a.length - 1, b.c1 + width(a) - 1); } return arr(n.f(x)); };
const serial = (v: Val) => Math.floor(num(v) + 1e-9);
const ymd = (v: Val) => partsOf(num(v));
const fromYmd = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d) / DAY + EPOCH;
const monthsOn = (v: Val, n: number, end: boolean) => { const p = ymd(v), last = new Date(Date.UTC(p.y, p.mo + n, 0)); return end ? last.getTime() / DAY + EPOCH : fromYmd(last.getUTCFullYear(), last.getUTCMonth() + 1, Math.min(p.d, last.getUTCDate())); };
const isOff = (n: number, off: Set<number>) => { const w = partsOf(n).wd; return w === 0 || w === 6 || off.has(n); };
const daysOff = (v?: V) => new Set(v === undefined ? [] : flat(v).filter((x) => x !== "").map(serial));
// How much work one round of a sheet may take, in all its formulas together: this also runs on the server.
const WORK = 60_000_000, LONGEST = 50_000;
let fuel = WORK;
const spend = (n: number) => { fuel -= n; if (fuel < 0) throw new Bad("#ERROR!"); };
const made = (n: number) => { if (n > LONGEST) throw new Bad("#VALUE!"); spend(n); };
const joined = (parts: string[], sep = ""): string => { made(parts.reduce((n, p) => n + p.length, 0) + sep.length * Math.max(0, parts.length - 1)); return parts.join(sep); };
const patterns = new Map<string, Pattern | null>();
const regex = (t: Val): Pattern => {
  const p = text(t);
  let got = patterns.get(p);
  if (got === undefined) { try { got = readPattern(p); } catch { got = null; } if (patterns.size > 500) patterns.clear(); patterns.set(p, got); }
  if (!got) throw new Bad("#VALUE!");
  return got;
};
const short = (v: Val) => text(v).slice(0, 5000);
const same = (a: Val, b: Val) => { try { return (typeof a === "number") === (typeof b === "number") || momentOf(String(a)) || momentOf(String(b)) ? order(a, b) === 0 : false; } catch { return false; } };
// Where a value is in a list. how: 0 exactly, 1 the last one not above it, -1 the last one not below it, 2 with * and ?.
function find(want: Val, list: Val[], how: number, back = false): number {
  text(want);
  if (how === 0 || how === 2) {
    const wild = how === 2 && typeof want === "string" && /[*?]/.test(want);
    const hit = (v: Val) => (wild ? typeof v === "string" && glob(want as string, v) : v !== "" && same(v, want));
    if (back) { for (let i = list.length - 1; i >= 0; i--) if (hit(list[i]!)) return i; return -1; }
    return list.findIndex(hit);
  }
  let best = -1;
  for (let i = 0; i < list.length; i++) { const v = list[i]!; if (v === "" || isErr(v) || (typeof v === "number") !== (typeof want === "number")) continue; if (how === 1 ? order(v, want) <= 0 : order(v, want) >= 0) best = i; else break; }
  return best;
}
const rowKey = (r: Val[]) => JSON.stringify(r.map((v) => (typeof v === "string" ? v.toLowerCase() : v)));
const sorter = (keys: [number, boolean][]) => (a: Val[], b: Val[]) => { for (const [c, up] of keys) { const x = a[c] ?? "", y = b[c] ?? ""; if (x === y) continue; if (x === "") return 1; if (y === "") return -1; const d = isErr(x) || isErr(y) ? 0 : order(x, y); if (d) return up ? d : -d; } return 0; };
const AGG: Record<string, (v: V) => Val> = {
  SUM: (v) => sumOf([v]), COUNT: (v) => nums([v]).xs.length, COUNTA: (v) => flat(v).filter((x) => x !== "").length, AVERAGE: (v) => { const n = nums([v]); return n.back(mean(n.xs)); },
  MIN: (v) => { const n = nums([v]); return n.xs.length ? n.back(n.xs.reduce((a, b) => Math.min(a, b))) : 0; }, MAX: (v) => { const n = nums([v]); return n.xs.length ? n.back(n.xs.reduce((a, b) => Math.max(a, b))) : 0; },
  MEDIAN: (v) => median(nums([v]).xs), COUNTUNIQUE: (v) => new Set(flat(v).filter((x) => x !== "").map((x) => rowKey([x]))).size, PRODUCT: (v) => nums([v]).xs.reduce((a, b) => a * b, 1),
};
export const AGGS = Object.keys(AGG);
// A summary table: rows (and columns) by the values in one column, worked out from another. PIVOT(A1:D9, 1, 3, 4, "SUM")
function pivot(src: Arr, by: number, across: number, val: number, how: string): Arr {
  const agg = AGG[how];
  if (!agg || by < 1 || by > width(src) || val < 1 || val > width(src) || across > width(src)) throw new Bad("#VALUE!");
  const [head = [], ...rows] = src, name = (v: Val) => (v === "" ? "(Blank)" : v);
  const used = rows.filter((r) => r.some((v) => v !== ""));
  const uniq = (c: number) => { const seen = new Map<string, Val[]>(); for (const r of used) seen.set(rowKey([r[c]!]), [r[c]!]); return [...seen.values()].sort(sorter([[0, true]])).map((r) => r[0]!); };
  const down = uniq(by - 1), over = across > 0 ? uniq(across - 1) : [];
  const calc = (r: (x: Val[]) => boolean): Val => { const xs = used.filter(r).map((x) => x[val - 1]!); if (!xs.length) return ""; try { return agg([xs]); } catch (e) { if (e instanceof Bad) return e.message; throw e; } };
  const is = (c: number, v: Val) => { const k = rowKey([v]); return (x: Val[]) => rowKey([x[c]!]) === k; };
  const label = `${how === "COUNTA" ? "COUNT" : how} of ${String(head[val - 1] ?? "")}`;
  return [
    [head[by - 1] ?? "", ...(over.length ? over.map(name) : []), over.length ? "Grand Total" : label],
    ...down.map((d) => { const a = is(by - 1, d); return [name(d), ...over.map((o) => { const b = is(across - 1, o); return calc((x) => a(x) && b(x)); }), calc(a)]; }),
    ["Grand Total", ...over.map((o) => calc(is(across - 1, o))), calc(() => true)],
  ];
}

// how: s one value in, one out (done for every cell of a block). a gets the values. l gets the parts before they're worked out.
type Fn = { how: "s" | "a" | "l"; lo: number; hi: number; args: string; say: string; f: (args: never[], x: Ctx) => V };
const LIB: Record<string, Fn> = {};
const s = (name: string, lo: number, hi: number, args: string, say: string, f: (...v: Val[]) => Val) => { LIB[name] = { how: "s", lo, hi, args, say, f: ((a: V[]) => each(a, (...v) => { for (const x of v) if (isErr(x)) throw new Bad(x as string); return f(...v); })) as never }; };
const a = (name: string, lo: number, hi: number, args: string, say: string, f: (v: V[], x: Ctx) => V) => { LIB[name] = { how: "a", lo, hi, args, say, f: f as never }; };
const l = (name: string, lo: number, hi: number, args: string, say: string, f: (n: Node[], x: Ctx) => V) => { LIB[name] = { how: "l", lo, hi, args, say, f: f as never }; };
const safe = (n: Node, x: Ctx): V => { try { return n.f(x); } catch (e) { if (e instanceof Bad) return e.message; throw e; } };
const MANY = 60;

for (const [n, say] of [["SUM", "Adds numbers"], ["AVERAGE", "The average"], ["MIN", "The smallest"], ["MAX", "The largest"], ["COUNT", "Counts the cells with numbers"], ["COUNTA", "Counts the cells that aren’t empty"], ["MEDIAN", "The middle value"], ["PRODUCT", "Multiplies numbers"], ["COUNTUNIQUE", "Counts the different values"]] as const)
  a(n, 1, MANY, "value1, [value2, …]", say, (v) => {
    if (n === "SUM") return sumOf(v);
    if (n === "COUNT") return v.reduce((t: number, y) => t + (Array.isArray(y) ? y.flat().filter((q) => typeof q === "number" || (q !== "" && momentOf(q) !== null)).length : typeof y === "number" || parseNum(y) !== null || momentOf(y) !== null ? 1 : 0), 0);
    if (n === "COUNTA" || n === "COUNTUNIQUE") return AGG[n]!([v.flatMap(flat)]);
    const q = nums(v);
    if (n === "AVERAGE") return q.back(mean(q.xs));
    if (n === "MEDIAN") return q.back(median(q.xs));
    if (n === "PRODUCT") return q.xs.length ? q.xs.reduce((p, y) => p * y, 1) : 0;
    return q.xs.length ? q.back(q.xs.reduce((p, y) => (n === "MIN" ? Math.min(p, y) : Math.max(p, y)))) : 0;
  });
a("COUNTBLANK", 1, MANY, "range", "Counts the empty cells", (v) => v.flatMap(flat).filter((x) => x === "").length);
a("SUMSQ", 1, MANY, "value1, [value2, …]", "Adds the squares", (v) => total(nums(v).xs.map((x) => x * x)));
a("MODE", 1, MANY, "value1, [value2, …]", "The value that comes up most", (v) => { const q = nums(v), n = new Map<number, number>(); for (const x of q.xs) n.set(x, (n.get(x) ?? 0) + 1); let best = -1, k = 1; for (const [x, c] of n) if (c > k) { k = c; best = x; } if (k < 2) throw new Bad("#N/A"); return q.back(best); });
a("GEOMEAN", 1, MANY, "value1, [value2, …]", "The geometric mean", (v) => { const x = nums(v).xs; if (!x.length || x.some((y) => y <= 0)) throw new Bad("#NUM!"); return Math.exp(mean(x.map(Math.log))); });
for (const [n, less, root] of [["STDEV", 1, 1], ["STDEVP", 0, 1], ["VAR", 1, 0], ["VARP", 0, 0], ["STDEV.S", 1, 1], ["STDEV.P", 0, 1], ["VAR.S", 1, 0], ["VAR.P", 0, 0]] as const)
  a(n, 1, MANY, "value1, [value2, …]", `${root ? "Standard deviation" : "Variance"} of ${less ? "a sample" : "everyone"}`, (v) => { const x = variance(nums(v).xs, less); return root ? Math.sqrt(x) : x; });
for (const n of ["LARGE", "SMALL"] as const) a(n, 2, 2, "data, n", n === "LARGE" ? "The nth largest" : "The nth smallest", (v) => { const q = nums([arr(v[0]!)]), xs = q.xs.sort((p, y) => (n === "LARGE" ? y - p : p - y)); return each([v[1]!], (k) => { const x = xs[Math.trunc(num(k)) - 1]; if (x === undefined) throw new Bad("#NUM!"); return q.back(x); }); });
for (const n of ["RANK", "RANK.EQ"]) a(n, 2, 3, "value, data, [is_ascending]", "Where a number comes in a list", (v) => { const xs = nums([arr(v[1]!)]).xs, up = v[2] !== undefined && truth(one(v[2])); return each([v[0]!], (q) => { const n0 = num(q); if (!xs.includes(n0)) throw new Bad("#N/A"); return 1 + xs.filter((x) => (up ? x < n0 : x > n0)).length; }); });
for (const n of ["PERCENTILE", "QUARTILE", "PERCENTILE.INC", "QUARTILE.INC"]) a(n, 2, 2, n[0] === "P" ? "data, percentile" : "data, quartile_number", n[0] === "P" ? "The value at a percentile" : "The value at a quarter", (v) => { const q = nums([arr(v[0]!)]); return q.back(percentile(q.xs, num(one(v[1]!)) / (n[0] === "P" ? 1 : 4))); });
for (const n of ["PERCENTRANK", "PERCENTRANK.INC"]) a(n, 2, 3, "data, value", "How far up the list a value is, as a share", (v) => { const xs = nums([arr(v[0]!)]).xs.sort((p, q) => p - q), t = num(one(v[1]!)), i = xs.findIndex((x) => x >= t); if (i < 0 || t < xs[0]! || xs.length < 2) throw new Bad("#N/A"); const at = xs[i] === t ? i : i - 1 + (t - xs[i - 1]!) / (xs[i]! - xs[i - 1]!); return Math.trunc((at / (xs.length - 1)) * 1000) / 1000; });
const pairsOf = (v: V[]) => { const p = flat(v[0]!), q = flat(v[1]!); if (p.length !== q.length) throw new Bad("#N/A"); const k = p.map((x, i) => [x, q[i]!] as const).filter(([x, y]) => typeof x === "number" && typeof y === "number") as [number, number][]; const xs = k.map((x) => x[0]), ys = k.map((x) => x[1]), mx = mean(xs), my = mean(ys); return { xs, ys, mx, my, xy: total(k.map(([x, y]) => (x - mx) * (y - my))), xx: total(xs.map((x) => (x - mx) ** 2)), yy: total(ys.map((y) => (y - my) ** 2)) }; };
const div = (p: number, q: number) => { if (q === 0) throw new Bad("#DIV/0!"); return p / q; };
a("CORREL", 2, 2, "data_y, data_x", "How closely two lists move together (-1 to 1)", (v) => { const p = pairsOf(v); return div(p.xy, Math.sqrt(p.xx * p.yy)); });
a("SLOPE", 2, 2, "data_y, data_x", "The slope of the line through the points", (v) => { const p = pairsOf([v[1]!, v[0]!]); return div(p.xy, p.xx); });
a("INTERCEPT", 2, 2, "data_y, data_x", "Where the line through the points starts", (v) => { const p = pairsOf([v[1]!, v[0]!]); return p.my - div(p.xy, p.xx) * p.mx; });
a("SUMPRODUCT", 1, MANY, "array1, [array2, …]", "Multiplies matching cells, then adds them up", (v) => { const as = v.map(flat); if (as.some((x) => x.length !== as[0]!.length)) throw new Bad("#VALUE!"); return total(as[0]!.map((_, i) => as.reduce((p, x) => { const y = x[i]!; if (isErr(y)) throw new Bad(y as string); return p * (typeof y === "number" ? y : y === "TRUE" ? 1 : 0); }, 1))); });
a("SUBTOTAL", 2, MANY, "function_code, range1, …", "A total by code: 1 average, 2 count, 3 counta, 4 max, 5 min, 9 sum", (v) => { const k = ({ 1: "AVERAGE", 2: "COUNT", 3: "COUNTA", 4: "MAX", 5: "MIN", 6: "PRODUCT", 9: "SUM" } as Record<number, string>)[num(one(v[0]!)) % 100]; if (!k) throw new Bad("#VALUE!"); return AGG[k]!([v.slice(1).flatMap(flat)]); });

l("COUNTIF", 2, 2, "range, criterion", "Counts the cells that match, like \"Done\" or \">5\"", (n, x) => { const src = arr(n[0]!.f(x)); return each([n[1]!.f(x)], (w) => flat(src).filter(test(w)).length); });
l("SUMIF", 2, 3, "range, criterion, [sum_range]", "Adds the cells beside the ones that match", (n, x) => { const src = arr(n[0]!.f(x)), b = besides(n, x, src); return each([n[1]!.f(x)], (w) => total(pickNums(b, flat(src).map(test(w))))); });
l("AVERAGEIF", 2, 3, "range, criterion, [average_range]", "Averages the cells beside the ones that match", (n, x) => { const src = arr(n[0]!.f(x)), b = besides(n, x, src); return each([n[1]!.f(x)], (w) => mean(pickNums(b, flat(src).map(test(w))))); });
a("COUNTIFS", 2, MANY, "range1, criterion1, [range2, criterion2, …]", "Counts the rows where every test holds", (v) => matching(v).filter(Boolean).length);
for (const [n, say, f] of [["SUMIFS", "Adds the rows where every test holds", total], ["AVERAGEIFS", "Averages the rows where every test holds", mean], ["MAXIFS", "The largest where every test holds", (x: number[]) => (x.length ? Math.max(...x) : 0)], ["MINIFS", "The smallest where every test holds", (x: number[]) => (x.length ? Math.min(...x) : 0)]] as const)
  a(n, 3, MANY, `${n === "SUMIFS" ? "sum_range" : "range"}, range1, criterion1, [range2, criterion2, …]`, say, (v) => { const b = arr(v[0]!); return f(pickNums(b, matching(v.slice(1), b))); });

l("IF", 2, 3, "test, value_if_true, [value_if_false]", "One answer when it’s true, another when it’s not", (n, x) => {
  const t = n[0]!.f(x);
  if (!Array.isArray(t)) return truth(t) ? n[1]!.f(x) : n[2] ? n[2].f(x) : "FALSE";
  return each([t, safe(n[1]!, x), n[2] ? safe(n[2], x) : "FALSE"], (q, p, r) => (truth(q) ? p : r));
});
l("IFS", 2, MANY, "test1, value1, [test2, value2, …]", "The value of the first test that’s true", (n, x) => { for (let i = 0; i + 1 < n.length; i += 2) if (truth(one(n[i]!.f(x)))) return n[i + 1]!.f(x); throw new Bad("#N/A"); });
l("IFERROR", 1, 2, "value, [value_if_error]", "Something else when a formula has an error", (n, x) => { const v = safe(n[0]!, x); return Array.isArray(v) ? v.map((r) => r.map((y) => (isErr(y) ? (n[1] ? one(n[1].f(x)) : "") : y))) : isErr(v) ? (n[1] ? n[1].f(x) : "") : v; });
l("IFNA", 1, 2, "value, [value_if_na]", "Something else when nothing was found (#N/A)", (n, x) => { const v = safe(n[0]!, x); if (v === "#N/A") return n[1] ? n[1].f(x) : ""; if (isErr(v as Val)) throw new Bad(v as string); return v; });
l("SWITCH", 3, MANY, "expression, case1, value1, [case2, value2, …], [default]", "Picks a value by what the first part is", (n, x) => { const v = one(n[0]!.f(x)); let i = 1; for (; i + 1 < n.length; i += 2) if (order(v, one(n[i]!.f(x))) === 0) return n[i + 1]!.f(x); if (i < n.length) return n[i]!.f(x); throw new Bad("#N/A"); });
l("CHOOSE", 2, MANY, "index, choice1, [choice2, …]", "Picks a choice by its number", (n, x) => { const k = n[Math.trunc(num(one(n[0]!.f(x))))]; if (!k || k === n[0]) throw new Bad("#NUM!"); return k.f(x); });
for (const [n, say] of [["AND", "TRUE when every part is"], ["OR", "TRUE when any part is"], ["XOR", "TRUE when an odd number of parts are"]] as const) a(n, 1, MANY, "test1, [test2, …]", say, (v) => { const b = v.flatMap((y) => (Array.isArray(y) ? y.flat().filter((q) => q !== "") : [y])).map(truth); return yes(n === "AND" ? b.every(Boolean) : n === "OR" ? b.some(Boolean) : b.filter(Boolean).length % 2 === 1); });
s("NOT", 1, 1, "test", "Turns TRUE into FALSE, and back", (v) => yes(!truth(v!)));
a("TRUE", 0, 0, "", "TRUE", () => "TRUE"); a("FALSE", 0, 0, "", "FALSE", () => "FALSE");
l("NA", 0, 0, "", "The “not available” error, #N/A", () => { throw new Bad("#N/A"); });
for (const [n, say, f] of [
  ["ISBLANK", "Is the cell empty?", (v: Val) => v === ""], ["ISNUMBER", "Is it a number?", (v: Val) => typeof v === "number" || (v !== "" && momentOf(v) !== null)], ["ISTEXT", "Is it text?", (v: Val) => typeof v === "string" && v !== "" && v !== "TRUE" && v !== "FALSE" && !isErr(v) && !momentOf(v)], ["ISNONTEXT", "Is it anything but text?", (v: Val) => typeof v === "number" || v === "" || v === "TRUE" || v === "FALSE" || isErr(v) || !!momentOf(v)],
  ["ISLOGICAL", "Is it TRUE or FALSE?", (v: Val) => v === "TRUE" || v === "FALSE"], ["ISERROR", "Is it an error?", isErr], ["ISERR", "Is it an error other than #N/A?", (v: Val) => isErr(v) && v !== "#N/A"], ["ISNA", "Is it #N/A?", (v: Val) => v === "#N/A"],
  ["ISDATE", "Is it a date?", (v: Val) => typeof v === "string" && /[dz]/.test(momentOf(v)?.kind ?? "")], ["ISEMAIL", "Is it an email address?", (v: Val) => typeof v === "string" && /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(v)], ["ISURL", "Is it a web address?", (v: Val) => typeof v === "string" && /^(https?:\/\/)?[\w-]+(\.[\w-]+)+(\/\S*)?$/i.test(v)],
] as [string, string, (v: Val) => boolean][]) l(n, 1, 1, "value", say, (q, x) => each([safe(q[0]!, x)], (v) => yes(f(v!))));
l("ISFORMULA", 1, 1, "cell", "Does the cell hold a formula?", (n, x) => { if (!n[0]!.ref) throw new Bad("#N/A"); const b = boxOf(n[0]!.ref, x); return yes(x.formula(b.tab, b.r1, b.c1)); });
s("ISEVEN", 1, 1, "value", "Is it even?", (v) => yes(Math.trunc(num(v!)) % 2 === 0)); s("ISODD", 1, 1, "value", "Is it odd?", (v) => yes(Math.trunc(num(v!)) % 2 !== 0));
s("N", 1, 1, "value", "The value as a number", (v) => (typeof v === "number" ? v : v === "TRUE" ? 1 : momentOf(v!)?.n ?? 0));
s("T", 1, 1, "value", "The value if it’s text", (v) => (typeof v === "string" ? v : ""));

const m1 = (name: string, say: string, f: (n: number) => number) => s(name, 1, 1, "value", say, (v) => f(num(v!)));
m1("ABS", "Without the minus sign", Math.abs); m1("INT", "Rounded down to a whole number", Math.floor); m1("SIGN", "-1, 0 or 1", Math.sign); m1("EXP", "e to a power", Math.exp);
m1("SQRT", "The square root", (n) => { if (n < 0) throw new Bad("#NUM!"); return Math.sqrt(n); }); m1("LN", "The natural logarithm", (n) => { if (n <= 0) throw new Bad("#NUM!"); return Math.log(n); }); m1("LOG10", "The logarithm, base 10", (n) => { if (n <= 0) throw new Bad("#NUM!"); return Math.log10(n); });
m1("SIN", "The sine of an angle in radians", Math.sin); m1("COS", "The cosine of an angle in radians", Math.cos); m1("TAN", "The tangent of an angle in radians", Math.tan); m1("ASIN", "The inverse sine", Math.asin); m1("ACOS", "The inverse cosine", Math.acos); m1("ATAN", "The inverse tangent", Math.atan); m1("RADIANS", "Degrees to radians", (n) => (n * Math.PI) / 180); m1("DEGREES", "Radians to degrees", (n) => (n * 180) / Math.PI);
m1("EVEN", "Up to the next even number", (n) => Math.sign(n) * Math.ceil(Math.abs(n) / 2) * 2); m1("ODD", "Up to the next odd number", (n) => (n === 0 ? 1 : Math.sign(n) * (Math.ceil((Math.abs(n) - 1) / 2) * 2 + 1)));
m1("FACT", "The factorial", (n) => { n = Math.trunc(n); if (n < 0 || n > 170) throw new Bad("#NUM!"); let p = 1; for (let i = 2; i <= n; i++) p *= i; return p; });
s("ATAN2", 2, 2, "x, y", "The angle to a point", (x, y) => Math.atan2(num(y!), num(x!)));
s("LOG", 1, 2, "value, [base]", "The logarithm (base 10 unless you say)", (v, b = 10) => { const n = num(v!), k = num(b); if (n <= 0 || k <= 0 || k === 1) throw new Bad("#NUM!"); return Math.log(n) / Math.log(k); });
s("ROUND", 1, 2, "value, [places]", "Rounds to so many decimals", (v, d = 0) => roundTo(num(v!), Math.trunc(num(d))));
const cut = (v: Val, d: Val, up: boolean) => { const n = num(v), k = 10 ** Math.trunc(num(d)), x = Number((Math.abs(n) * k).toPrecision(14)); return (Math.sign(n) * (up ? Math.ceil(x) : Math.floor(x))) / k; };
s("ROUNDUP", 1, 2, "value, [places]", "Rounds up", (v, d = 0) => cut(v!, d, true)); s("ROUNDDOWN", 1, 2, "value, [places]", "Rounds down", (v, d = 0) => cut(v!, d, false)); s("TRUNC", 1, 2, "value, [places]", "Cuts off the decimals", (v, d = 0) => cut(v!, d, false));
const step = (f: (n: number) => number) => (v?: Val, k: Val = 1) => { const n = num(v!), q = num(k); return q === 0 ? 0 : Number((f(Number((n / q).toPrecision(14))) * q).toPrecision(14)); };
for (const n of ["CEILING", "CEILING.MATH"]) s(n, 1, 2, "value, [factor]", "Up to the next multiple", step(Math.ceil)); for (const n of ["FLOOR", "FLOOR.MATH"]) s(n, 1, 2, "value, [factor]", "Down to the last multiple", step(Math.floor)); s("MROUND", 2, 2, "value, factor", "To the nearest multiple", step(Math.round));
s("MOD", 2, 2, "dividend, divisor", "What’s left after dividing", (p, q) => { const x = num(p!), y = num(q!); if (!y) throw new Bad("#DIV/0!"); return Number((x - y * Math.floor(x / y)).toPrecision(14)); });
s("QUOTIENT", 2, 2, "dividend, divisor", "How many whole times it goes in", (p, q) => Math.trunc(div(num(p!), num(q!))));
for (const n of ["POWER", "POW"]) s(n, 2, 2, "base, exponent", "A number to a power", (p, q) => num(p!) ** num(q!));
s("COMBIN", 2, 2, "n, k", "How many ways to pick k from n", (n, k) => { const x = Math.trunc(num(n!)), y = Math.trunc(num(k!)); if (y < 0 || x < y) throw new Bad("#NUM!"); let p = 1; for (let i = 1; i <= Math.min(y, x - y); i++) p = (p * (x - Math.min(y, x - y) + i)) / i; return Math.round(p); });
const gcd = (p: number, q: number): number => (q ? gcd(q, p % q) : p);
a("GCD", 1, MANY, "value1, …", "The greatest common divisor", (v) => nums(v).xs.map((x) => Math.abs(Math.trunc(x))).reduce(gcd)); a("LCM", 1, MANY, "value1, …", "The least common multiple", (v) => nums(v).xs.map((x) => Math.abs(Math.trunc(x))).reduce((p, q) => (p && q ? (p * q) / gcd(p, q) : 0)));
a("PI", 0, 0, "", "3.14159…", () => Math.PI); a("RAND", 0, 0, "", "A random number from 0 to 1", () => Math.random());
s("RANDBETWEEN", 2, 2, "low, high", "A random whole number", (p, q) => { const x = Math.ceil(num(p!)), y = Math.floor(num(q!)); if (y < x) throw new Bad("#NUM!"); return x + Math.floor(Math.random() * (y - x + 1)); });
const pay = (r: number, n: number, pv: number, fv: number, end: number) => (r === 0 ? -(pv + fv) / n : (-r * (pv * (1 + r) ** n + fv)) / ((1 + r * end) * ((1 + r) ** n - 1)));
s("PMT", 3, 5, "rate, periods, present_value, [future_value], [end_or_beginning]", "The payment on a loan", (r, n, p, f = 0, e = 0) => pay(num(r!), num(n!), num(p!), num(f), num(e)));
s("FV", 3, 5, "rate, periods, payment, [present_value], [end_or_beginning]", "What savings grow to", (r, n, p, v = 0, e = 0) => { const q = num(r!), k = num(n!); return q === 0 ? -(num(v) + num(p!) * k) : -(num(v) * (1 + q) ** k + (num(p!) * (1 + q * num(e)) * ((1 + q) ** k - 1)) / q); });
s("PV", 3, 5, "rate, periods, payment, [future_value], [end_or_beginning]", "What payments are worth today", (r, n, p, f = 0, e = 0) => { const q = num(r!), k = num(n!); return q === 0 ? -(num(f) + num(p!) * k) : -(num(f) + (num(p!) * (1 + q * num(e)) * ((1 + q) ** k - 1)) / q) / (1 + q) ** k; });
a("NPV", 2, MANY, "discount, cashflow1, [cashflow2, …]", "Net present value", (v) => { const r = num(one(v[0]!)); return total(nums(v.slice(1)).xs.map((x, i) => x / (1 + r) ** (i + 1))); });

for (const n of ["CONCATENATE", "CONCAT"]) a(n, 1, MANY, "text1, [text2, …]", "Joins text", (v) => joined(v.flatMap(flat).map(text)));
a("TEXTJOIN", 3, MANY, "delimiter, ignore_empty, text1, [text2, …]", "Joins text with something in between", (v) => { const skip = truth(one(v[1]!)); return joined(v.slice(2).flatMap(flat).map(text).filter((t) => !skip || t), text(one(v[0]!))); });
a("JOIN", 2, MANY, "delimiter, value_or_array1, …", "Joins cells with something in between", (v) => joined(v.slice(1).flatMap(flat).map(text), text(one(v[0]!))));
s("LEN", 1, 1, "text", "How many characters", (v) => text(v!).length); s("UPPER", 1, 1, "text", "ALL CAPITALS", (v) => text(v!).toUpperCase()); s("LOWER", 1, 1, "text", "all small letters", (v) => text(v!).toLowerCase());
s("PROPER", 1, 1, "text", "A Capital on Each Word", (v) => text(v!).toLowerCase().replace(/(^|[^\p{L}'’])(\p{L})/gu, (_w, p: string, q: string) => p + q.toUpperCase())); s("TRIM", 1, 1, "text", "Without extra spaces", (v) => text(v!).trim().replace(/ +/g, " ")); s("CLEAN", 1, 1, "text", "Without characters that don’t print", (v) => text(v!).replace(/[\u0000-\u001f]/g, ""));
const count = (v: Val) => { const n = Math.trunc(num(v)); if (n < 0) throw new Bad("#VALUE!"); return n; };
s("LEFT", 1, 2, "text, [number_of_characters]", "The first characters", (v, n = 1) => text(v!).slice(0, count(n))); s("RIGHT", 1, 2, "text, [number_of_characters]", "The last characters", (v, n = 1) => { const k = count(n); return k ? text(v!).slice(-k) : ""; }); s("MID", 3, 3, "text, starting_at, length", "Characters from the middle", (v, p, n) => { const i = count(p!); if (i < 1) throw new Bad("#VALUE!"); return text(v!).slice(i - 1, i - 1 + count(n!)); });
for (const n of ["FIND", "SEARCH"]) s(n, 2, 3, "search_for, text_to_search, [starting_at]", n === "FIND" ? "Where one text starts in another (capitals matter)" : "Where one text starts in another", (q, v, p = 1) => { const f = (t: Val) => (n === "FIND" ? text(t) : text(t).toLowerCase()), i = f(v!).indexOf(f(q!), Math.max(0, count(p) - 1)); if (i < 0) throw new Bad("#VALUE!"); return i + 1; });
s("SUBSTITUTE", 3, 4, "text_to_search, search_for, replace_with, [occurrence_number]", "Swaps text for other text", (v, q, w, k) => { const t = text(v!), f = text(q!), to = text(w!); if (!f) return t; const p = t.split(f); if (k === undefined) return joined(p, to); const n = count(k); return n < 1 || n >= p.length ? t : joined([p.slice(0, n).join(f), to, p.slice(n).join(f)]); });
s("REPLACE", 4, 4, "text, position, length, new_text", "Swaps characters by their place", (v, p, n, w) => { const t = text(v!), i = count(p!) - 1; return joined([t.slice(0, Math.max(0, i)), text(w!), t.slice(Math.max(0, i) + count(n!))]); });
s("REPT", 2, 2, "text_to_repeat, number_of_repetitions", "Repeats text", (v, n) => { const t = text(v!), k = count(n!); made(t.length * k); return t.repeat(k); }); s("EXACT", 2, 2, "string1, string2", "Are they exactly the same?", (p, q) => yes(text(p!) === text(q!)));
s("TEXT", 2, 2, "number, format", "A number or date in a format, like \"0.00\" or \"mmm d\"", (v, f) => pattern(v!, text(f!))); s("VALUE", 1, 1, "text", "Text turned into a number", num);
s("DOLLAR", 1, 2, "number, [number_of_places]", "As money", (v, d = 2) => pattern(num(v!), `$#,##0${count(d) ? `.${"0".repeat(Math.min(10, count(d)))}` : ""}`)); s("FIXED", 1, 3, "number, [number_of_places], [suppress_separator]", "With a set number of decimals", (v, d = 2, q = "FALSE") => pattern(num(v!), `${truth(q) ? "0" : "#,##0"}${count(d) ? `.${"0".repeat(Math.min(10, count(d)))}` : ""}`));
s("CHAR", 1, 1, "number", "The character with that number", (v) => { const n = count(v!); if (n < 1 || n > 0x10ffff) throw new Bad("#NUM!"); return String.fromCodePoint(n); }); s("CODE", 1, 1, "text", "The number of the first character", (v) => { const c = text(v!).codePointAt(0); if (c === undefined) throw new Bad("#VALUE!"); return c; });
const typed = (t: string): Val => parseNum(t) ?? t;
a("SPLIT", 2, 4, "text, delimiter, [split_by_each], [remove_empty_text]", "Splits text into cells", (v) => { const d = text(one(v[1]!)), eachOne = v[2] === undefined || truth(one(v[2])), drop = v[3] === undefined || truth(one(v[3])); if (!d) throw new Bad("#VALUE!"); const rows = arr(v[0]!).map((r) => { let p = [text(r[0]!)]; for (const q of eachOne ? [...d] : [d]) p = p.flatMap((t) => t.split(q)); if (drop) p = p.filter(Boolean); return (p.length ? p : [""]).slice(0, COLS).map(typed); }), w = Math.max(...rows.map((r) => r.length)); return rows.map((r) => [...r, ...Array.from({ length: w - r.length }, () => "")]); });
s("REGEXMATCH", 2, 2, "text, regular_expression", "Does the text match the pattern?", (v, q) => yes(!!findMatch(regex(q!), Array.from(short(v!)), 0, spend)));
s("REGEXREPLACE", 3, 3, "text, regular_expression, replacement", "Swaps what matches the pattern", (v, q, w) => swapMatches(regex(q!), short(v!), text(w!), (n) => { spend(n); }).slice(0, LONGEST));
s("REGEXEXTRACT", 2, 2, "text, regular_expression", "The part that matches the pattern", (v, q) => { const p = regex(q!), k = findMatch(p, Array.from(short(v!)), 0, spend); if (!k) throw new Bad("#N/A"); return k.parts[p.groups ? 1 : 0] ?? ""; });
s("HYPERLINK", 1, 2, "url, [link_label]", "A link", (u, t) => t ?? u!);

const here = () => { const d = new Date(); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()) / DAY + EPOCH; };
a("TODAY", 0, 0, "", "Today’s date", () => dayText(here())); a("NOW", 0, 0, "", "The date and time now", () => momentText(here(), "z"));
s("DATE", 3, 3, "year, month, day", "A date from its parts", (y, m, d) => { const q = Math.trunc(num(y!)); return dayText(fromYmd(q < 1900 ? q + 1900 : q, Math.trunc(num(m!)), Math.trunc(num(d!)))); }); s("TIME", 3, 3, "hour, minute, second", "A time from its parts", (h, m, q) => momentText((((num(h!) * 3600 + num(m!) * 60 + num(q!)) / 86400) % 1 + 1) % 1, "t"));
s("DATEVALUE", 1, 1, "date_string", "A date as a number", (v) => { const n = typeof v === "number" ? v : momentOf(v!)?.n; if (n === undefined) throw new Bad("#VALUE!"); return Math.floor(n); }); s("TIMEVALUE", 1, 1, "time_string", "A time as a share of the day", (v) => ((num(v!) % 1) + 1) % 1);
for (const [n, k, say] of [["YEAR", "y", "The year of a date"], ["MONTH", "mo", "The month of a date, 1 to 12"], ["DAY", "d", "The day of the month"], ["HOUR", "h", "The hour, 0 to 23"], ["MINUTE", "mi", "The minute"], ["SECOND", "s", "The second"]] as const) s(n, 1, 1, "date", say, (v) => ymd(v!)[k]);
s("WEEKDAY", 1, 2, "date, [type]", "The day of the week: 1 is Sunday (type 2: 1 is Monday)", (v, t = 1) => { const w = ymd(v!).wd, k = num(t); return k === 2 ? w || 7 : k === 3 ? (w + 6) % 7 : w + 1; });
s("WEEKNUM", 1, 2, "date, [type]", "The week of the year", (v, t = 1) => { const p = ymd(v!), jan = fromYmd(p.y, 1, 1), shift = num(t) === 2 ? (partsOf(jan).wd + 6) % 7 : partsOf(jan).wd; return Math.floor((serial(v!) - jan + shift) / 7) + 1; }); s("ISOWEEKNUM", 1, 1, "date", "The week of the year, the ISO way", (v) => { const n = serial(v!), th = n - ((partsOf(n).wd + 6) % 7) + 3; return Math.floor((th - fromYmd(partsOf(th).y, 1, 1)) / 7) + 1; });
s("DAYS", 2, 2, "end_date, start_date", "Days between two dates", (e, b) => serial(e!) - serial(b!)); s("EDATE", 2, 2, "start_date, months", "So many months later", (v, n) => dayText(monthsOn(v!, Math.trunc(num(n!)), false))); s("EOMONTH", 2, 2, "start_date, months", "The last day of a month", (v, n) => dayText(monthsOn(v!, Math.trunc(num(n!)), true)));
s("DATEDIF", 3, 3, "start_date, end_date, unit", "Time between dates: \"D\", \"M\" or \"Y\"", (b, e, u) => { const x = serial(b!), y = serial(e!), p = partsOf(x), q = partsOf(y), k = text(u!).toUpperCase(); if (y < x) throw new Bad("#NUM!"); const months = (q.y - p.y) * 12 + q.mo - p.mo - (q.d < p.d ? 1 : 0); if (k === "D") return y - x; if (k === "M") return months; if (k === "Y") return Math.floor(months / 12); if (k === "YM") return months % 12; if (k === "MD") return y - monthsOn(x, months, false); if (k === "YD") return y - monthsOn(x, Math.floor(months / 12) * 12, false); throw new Bad("#NUM!"); });
s("YEARFRAC", 2, 3, "start_date, end_date", "Years between two dates, with the part", (b, e) => { const p = ymd(b!), q = ymd(e!); return Math.abs(((q.y - p.y) * 360 + (q.mo - p.mo) * 30 + Math.min(30, q.d) - Math.min(30, p.d)) / 360); });
a("NETWORKDAYS", 2, 3, "start_date, end_date, [holidays]", "Working days between two dates", (v) => { const off = daysOff(v[2]); return each([v[0]!, v[1]!], (b, e) => { const x = serial(b!), y = serial(e!); if (Math.abs(y - x) > 40000) throw new Bad("#NUM!"); let n = 0; for (let d = Math.min(x, y); d <= Math.max(x, y); d++) if (!isOff(d, off)) n++; return y < x ? -n : n; }); });
a("WORKDAY", 2, 3, "start_date, num_days, [holidays]", "The date so many working days on", (v) => { const off = daysOff(v[2]); return each([v[0]!, v[1]!], (b, k) => { let d = serial(b!), n = Math.trunc(num(k!)); if (Math.abs(n) > 20000) throw new Bad("#NUM!"); const go = Math.sign(n); while (n) { d += go; if (!isOff(d, off)) n -= go; } return dayText(d); }); });

a("VLOOKUP", 3, 4, "search_key, range, index, [is_sorted]", "Finds a row by its first column, and takes another column from it. End with FALSE for an exact match", (v) => { const t = arr(v[1]!), col = t.map((r) => r[0]!), near = v[3] === undefined || truth(one(v[3])); return each([v[0]!, v[2]!], (k, i) => { const c = Math.trunc(num(i!)); if (c < 1) throw new Bad("#VALUE!"); if (c > width(t)) throw new Bad("#REF!"); const r = find(k!, col, near ? 1 : 2); if (r < 0) throw new Bad("#N/A"); return t[r]![c - 1]!; }); });
a("HLOOKUP", 3, 4, "search_key, range, index, [is_sorted]", "Finds a column by its first row, and takes another row from it", (v) => { const t = arr(v[1]!), near = v[3] === undefined || truth(one(v[3])); return each([v[0]!, v[2]!], (k, i) => { const r = Math.trunc(num(i!)); if (r < 1) throw new Bad("#VALUE!"); if (r > t.length) throw new Bad("#REF!"); const c = find(k!, t[0]!, near ? 1 : 2); if (c < 0) throw new Bad("#N/A"); return t[r - 1]![c]!; }); });
const nearest = (k: Val, list: Val[], mode: number, back: boolean) => { const i = find(k, list, mode === 2 ? 2 : 0, back); if (i >= 0 || mode === 0 || mode === 2) return i; let best = -1; list.forEach((x, j) => { if (x === "" || isErr(x)) return; const d = order(x, k); if (mode < 0 ? d < 0 && (best < 0 || order(x, list[best]!) > 0) : d > 0 && (best < 0 || order(x, list[best]!) < 0)) best = j; }); return best; };
l("XLOOKUP", 3, 6, "search_key, lookup_range, result_range, [missing_value], [match_mode], [search_mode]", "Finds a value in one range and gives the matching one from another", (n, x) => { const look = arr(n[1]!.f(x)), res = arr(n[2]!.f(x)), down = width(look) === 1, list = down ? look.map((r) => r[0]!) : look[0]!, key = n[0]!.f(x); const mode = n[4] ? num(one(n[4].f(x))) : 0, back = !!n[5] && num(one(n[5].f(x))) < 0; const at = (k: Val) => nearest(k, list, mode, back); if (Array.isArray(key)) return key.map((r) => r.flatMap((k) => { const i = at(k); return i < 0 ? [n[3] ? one(n[3].f(x)) : "#N/A"] : down ? [res[i]?.[0] ?? "#N/A"] : [res[0]?.[i] ?? "#N/A"]; })); const i = at(key); if (i < 0) { if (n[3]) return n[3].f(x); throw new Bad("#N/A"); } const got = down ? [res[i] ?? []] : res.map((r) => [r[i] ?? ""]); return got.length === 1 && got[0]!.length === 1 ? got[0]![0]! : full(got); });
a("LOOKUP", 2, 3, "search_key, search_range, [result_range]", "Finds a value in a sorted list", (v) => { const t = arr(v[1]!), wide = width(t) > t.length, list = width(t) === 1 ? t.map((r) => r[0]!) : wide ? t[0]! : t.map((r) => r[0]!); const res = v[2] !== undefined ? flat(v[2]) : wide ? t[t.length - 1]! : t.map((r) => r[r.length - 1]!); return each([v[0]!], (k) => { const i = find(k!, list, 1); if (i < 0) throw new Bad("#N/A"); return res[i] ?? "#N/A"; }); });
a("MATCH", 2, 3, "search_key, range, [search_type]", "Where a value is in a list. End with 0 for an exact match", (v) => { const list = flat(v[1]!), how = v[2] === undefined ? 1 : Math.sign(num(one(v[2]))); return each([v[0]!], (k) => { const i = find(k!, list, how === 0 ? 2 : how); if (i < 0) throw new Bad("#N/A"); return i + 1; }); });
a("XMATCH", 2, 4, "search_key, lookup_range, [match_mode], [search_mode]", "Where a value is in a list", (v) => { const list = flat(v[1]!), mode = v[2] === undefined ? 0 : num(one(v[2])), back = v[3] !== undefined && num(one(v[3])) < 0; return each([v[0]!], (k) => { const i = nearest(k!, list, mode, back); if (i < 0) throw new Bad("#N/A"); return i + 1; }); });
a("INDEX", 1, 3, "reference, [row], [column]", "The cell at a row and column of a range", (v) => { const t = arr(v[0]!); let r = v[1] === undefined ? 0 : Math.trunc(num(one(v[1]))), c = v[2] === undefined ? 0 : Math.trunc(num(one(v[2]))); if (t.length === 1 && v[2] === undefined) { c = r; r = 1; } if (r < 0 || c < 0 || r > t.length || c > width(t)) throw new Bad("#REF!"); const rows = r ? [t[r - 1]!] : t, out = c ? rows.map((x) => [x[c - 1]!]) : rows; return out.length === 1 && out[0]!.length === 1 ? out[0]![0]! : out; });
const place = (name: string, say: string, f: (b: Box, x: Ctx) => V) => l(name, name === "ROW" || name === "COLUMN" ? 0 : 1, 1, "[cell_reference]", say, (n, x) => { if (!n[0]) return f({ tab: x.tab, r1: x.at[0], c1: x.at[1], r2: x.at[0], c2: x.at[1] }, x); if (n[0].ref) return f(boxOf(n[0].ref, x), x); const v = arr(n[0].f(x)); return name === "ROWS" ? v.length : name === "COLUMNS" ? width(v) : (() => { throw new Bad("#VALUE!"); })(); });
place("ROW", "The row number", (b) => (b.r1 === b.r2 ? b.r1 + 1 : Array.from({ length: b.r2 - b.r1 + 1 }, (_, i) => [b.r1 + i + 1]))); place("COLUMN", "The column number", (b) => (b.c1 === b.c2 ? b.c1 + 1 : [Array.from({ length: b.c2 - b.c1 + 1 }, (_, i) => b.c1 + i + 1)])); place("ROWS", "How many rows", (b) => b.r2 - b.r1 + 1); place("COLUMNS", "How many columns", (b) => b.c2 - b.c1 + 1);
l("OFFSET", 3, 5, "cell_reference, offset_rows, offset_columns, [height], [width]", "Cells so many rows and columns away", (n, x) => { if (!n[0]!.ref) throw new Bad("#VALUE!"); const b = boxOf(n[0]!.ref, x), k = (i: number, or: number) => (n[i] ? Math.trunc(num(one(n[i]!.f(x)))) : or); const r = b.r1 + k(1, 0), c = b.c1 + k(2, 0), h = k(3, b.r2 - b.r1 + 1), w = k(4, b.c2 - b.c1 + 1); if (r < 0 || c < 0 || h < 1 || w < 1) throw new Bad("#REF!"); const v = block(x, b.tab, r, c, r + h - 1, c + w - 1); return h === 1 && w === 1 ? v[0]![0]! : v; });
l("INDIRECT", 1, 2, "cell_reference_as_string", "The cell whose name is written as text", (n, x) => { const t = text(one(n[0]!.f(x))).trim(), k = new RegExp(`^${REF}$`, "i").exec(t); if (!k) { const nm = x.names[t.toUpperCase()]; if (nm) return named(t.toUpperCase(), x); throw new Bad("#REF!"); } return refValue(toRef(k), x); });
s("ADDRESS", 2, 5, "row, column, [absolute_mode], [use_a1], [sheet]", "A cell’s name as text", (r, c, m = 1, _u = "TRUE", t = "") => { const k = num(m), q = Math.trunc(num(c!)) - 1, p = Math.trunc(num(r!)); if (q < 0 || p < 1) throw new Bad("#VALUE!"); return `${t ? tabRef(text(t)) : ""}${k === 1 || k === 3 ? "$" : ""}${colName(q)}${k === 1 || k === 2 ? "$" : ""}${p}`; });

a("ARRAYFORMULA", 1, 1, "array_formula", "Works a formula out for a whole range at once", (v) => v[0]!); a("ARRAY_CONSTRAIN", 3, 3, "input_range, num_rows, num_cols", "The first rows and columns of a result", (v) => full(arr(v[0]!).slice(0, count(one(v[1]!))).map((r) => r.slice(0, count(one(v[2]!))))));
a("UNIQUE", 1, 3, "range, [by_column], [exactly_once]", "Each different row once", (v) => { const by = v[1] !== undefined && truth(one(v[1])), once = v[2] !== undefined && truth(one(v[2])), t = by ? flip(arr(v[0]!)) : arr(v[0]!), n = new Map<string, number>(); for (const r of t) n.set(rowKey(r), (n.get(rowKey(r)) ?? 0) + 1); const seen = new Set<string>(), out = t.filter((r) => { const k = rowKey(r); if (seen.has(k) || (once && n.get(k)! > 1)) return false; seen.add(k); return true; }); return full(by ? flip(out) : out); });
a("SORT", 1, MANY, "range, [sort_column, is_ascending, …]", "The rows in order", (v) => { const t = arr(v[0]!), keys: [number, boolean][] = []; for (let i = 1; i < v.length; i += 2) keys.push([Math.trunc(num(one(v[i]!))) - 1, v[i + 1] === undefined || truth(one(v[i + 1]!))]); return [...t].sort(sorter(keys.length ? keys : t[0]!.map((_, c) => [c, true]))); });
a("SORTN", 1, MANY, "range, [n], [ties], [sort_column, is_ascending, …]", "The first n rows, in order", (v) => { const t = arr(v[0]!), n = v[1] === undefined ? 1 : count(one(v[1])), keys: [number, boolean][] = []; for (let i = 3; i < v.length; i += 2) keys.push([Math.trunc(num(one(v[i]!))) - 1, v[i + 1] === undefined || truth(one(v[i + 1]!))]); return full([...t].sort(sorter(keys.length ? keys : [[0, true]])).slice(0, n)); });
a("FILTER", 2, MANY, "range, condition1, [condition2, …]", "Only the rows that match, like FILTER(A2:C, B2:B=\"Done\")", (v) => { const t = arr(v[0]!), conds = v.slice(1).map(arr), byCol = conds.every((c) => c.length === 1 && width(c) === width(t)) && t.length !== 1, src = byCol ? flip(t) : t; const ok = src.filter((_, i) => conds.every((c) => { const list = byCol ? c[0]! : c.map((r) => r[0]!); if (list.length !== src.length) throw new Bad("#N/A"); const q = list[i]!; return !isErr(q) && truth(q); })); return full(byCol ? flip(ok) : ok); });
a("TRANSPOSE", 1, 1, "range", "Rows become columns", (v) => flip(arr(v[0]!))); for (const n of ["FLATTEN", "TOCOL"]) a(n, 1, MANY, "range1, [range2, …]", "Everything in one column", (v) => v.flatMap(flat).map((q) => [q])); a("TOROW", 1, 1, "range", "Everything in one row", (v) => [flat(v[0]!)]);
a("SEQUENCE", 1, 4, "rows, [columns], [start], [step]", "Numbers in a row: 1, 2, 3…", (v) => { const k = (i: number, or: number) => (v[i] === undefined ? or : num(one(v[i]!))), h = Math.trunc(k(0, 1)), w = Math.trunc(k(1, 1)), from = k(2, 1), by = k(3, 1); if (h < 1 || w < 1 || h > ROWS || w > COLS) throw new Bad("#NUM!"); spend(h * w); return Array.from({ length: h }, (_, r) => Array.from({ length: w }, (_x, c) => from + (r * w + c) * by)); });
a("VSTACK", 1, MANY, "range1, [range2, …]", "Ranges one under another", (v) => { const as = v.map(arr), w = Math.max(...as.map(width)); return as.flatMap((t) => t.map((r) => [...r, ...Array.from({ length: w - r.length }, () => "#N/A")])); }); a("HSTACK", 1, MANY, "range1, [range2, …]", "Ranges side by side", (v) => { const as = v.map(arr), h = Math.max(...as.map((t) => t.length)); return Array.from({ length: h }, (_, r) => as.flatMap((t) => t[r] ?? Array.from({ length: width(t) }, () => "#N/A"))); });
a("PIVOT", 4, 5, "range, rows_column, columns_column_or_0, values_column, [\"SUM\"]", "A pivot table that keeps itself up to date (Data > Pivot Table)", (v) => pivot(arr(v[0]!), Math.trunc(num(one(v[1]!))), Math.trunc(num(one(v[2]!))), Math.trunc(num(one(v[3]!))), v[4] === undefined ? "SUM" : text(one(v[4])).toUpperCase()));

export const FUNCS = Object.keys(LIB).sort();
export const fnHelp = (name: string): { args: string; say: string } | null => (Object.hasOwn(LIB, name) ? { args: LIB[name]!.args, say: LIB[name]!.say } : null);

// ---------------------------------------------------------------------------
// Cell names
// ---------------------------------------------------------------------------

const TAB = `(?:'(?:[^']|'')+'|[A-Z_][A-Z0-9_]*)!`;
export const REF = `(${TAB})?(?:(\\$?)([A-Z]{1,2})(\\$?)([1-9]\\d{0,4})(?::(\\$?)([A-Z]{1,2})(?:(\\$?)([1-9]\\d{0,4}))?)?|(\\$?)([A-Z]{1,2}):(\\$?)([A-Z]{1,2})|(\\$?)([1-9]\\d{0,4}):(\\$?)([1-9]\\d{0,4}))(?![A-Z0-9_(.!])`;
export function toRef(k: RegExpExecArray | string[], at = 0): Ref {
  const g = (i: number) => k[at + i] ?? "";
  const end = (dc: string, c: string, dr: string, r: string): End => ({ dc, c: c ? colIdx(c) : -1, dr, r: r ? +r - 1 : -1 });
  if (g(3)) return { p: g(1), a: end(g(2), g(3), g(4), g(5)), z: g(7) ? end(g(6), g(7), g(8), g(9)) : null };
  if (g(11)) return { p: g(1), a: end(g(10), g(11), "", ""), z: end(g(12), g(13), "", "") };
  return { p: g(1), a: end("", "", g(14), g(15)), z: end("", "", g(16), g(17)) };
}
const endText = (e: End) => `${e.c >= 0 ? e.dc + colName(e.c) : ""}${e.r >= 0 ? `${e.dr}${e.r + 1}` : ""}`;
export const refText = (r: Ref): string => { for (const e of r.z ? [r.a, r.z] : [r.a]) if (e.c > 701 || e.r > 99998 || (e.c < 0 && e.r < 0)) return "#REF!"; return `${r.p}${endText(r.a)}${r.z ? `:${endText(r.z)}` : ""}`; };
export const tabName = (p: string) => (p[0] === "'" ? p.slice(1, -2).replace(/''/g, "'") : p.slice(0, -1));
export const tabRef = (name: string) => (/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) && !/^[A-Za-z]{1,2}\d+$/.test(name) ? `${name}!` : `'${name.replace(/'/g, "''")}'!`);
const SCAN = new RegExp(`"(?:[^"]|"")*"|(?<![A-Z0-9_$.'"!#])${REF}`, "gi");
// Every cell name in a formula, changed by fn. Words in quotes stay as they are.
export const eachRef = (f: string, fn: (r: Ref, at: number, len: number) => string): string =>
  f.replace(SCAN, (...k: unknown[]) => { const all = k[0] as string; return all[0] === '"' ? all : fn(toRef(k as string[]), k[18] as number, all.length); });
// Capitals everywhere except inside quotes.
const outside = (f: string, fn: (part: string) => string) => f.replace(/"(?:[^"]|"")*"?|'(?:[^']|'')*'!|[^"']+|'/g, (x) => (x[0] === '"' || (x[0] === "'" && x.length > 1) ? x : fn(x)));
export const upper = (f: string) => outside(f, (x) => x.toUpperCase());
// A formula as it's kept: capitals, tab names as they're spelled, and any brackets left open closed.
export function tidyFormula(f: string, tabs: string[] = []): string {
  let t = outside(f.trim(), (x) => x.replace(/[“”„]/g, '"')); // phones type curly quotes
  if (t.split('"').length % 2 === 0) t = `${t.replace(/\)+$/, "")}"${/\)+$/.exec(t)?.[0] ?? ""}`; // a quote left open
  t = upper(t);
  let open = 0;
  outside(t, (x) => { open += x.split("(").length - x.split(")").length; return x; });
  t += ")".repeat(Math.max(0, open));
  return t.includes("!") ? eachRef(t, (r) => { const hit = r.p && tabs.find((n) => n.toLowerCase() === tabName(r.p).toLowerCase()); return refText(hit ? { ...r, p: tabRef(hit) } : r); }) : t;
}
// A formula copied dr rows down and dc columns right.
export const moveRefs = (f: string, dr: number, dc: number): string => eachRef(f, (r) => {
  const go = (e: End): End => ({ ...e, c: e.c < 0 || e.dc ? e.c : e.c + dc, r: e.r < 0 || e.dr ? e.r : e.r + dr });
  const a2 = go(r.a), z2 = r.z && go(r.z);
  for (const [e, was] of [[a2, r.a], [z2, r.z]] as const) if (e && was && ((was.c >= 0 && e.c < 0) || (was.r >= 0 && e.r < 0))) return "#REF!";
  return refText({ ...r, a: a2, z: z2 });
});
type Axis = "r" | "c";
const spanOf = (r: Ref, k: Axis): [number, number] => { const p = r.a[k], q = r.z ? r.z[k] : p; return p < 0 || q < 0 ? [p, q] : [Math.min(p, q), Math.max(p, q)]; };
const withSpan = (r: Ref, k: Axis, p: number, q: number): string => refText({ ...r, a: { ...r.a, [k]: p }, z: r.z && { ...r.z, [k]: q } });
// Formulas after n rows (or columns) go in (n > 0) or come out (n < 0) at `at`. mine: does this tab name mean the tab that changed?
export function adjust(f: string, axis: Axis, at: number, n: number, mine: (p: string) => boolean): string {
  const end = at - n; // first one after a removed block
  const first = (x: number) => (n > 0 ? (x >= at ? x + n : x) : x >= end ? x + n : x >= at ? at : x);
  const last = (x: number) => (n > 0 ? (x >= at ? x + n : x) : x >= end ? x + n : x >= at ? at - 1 : x);
  return eachRef(f, (r) => {
    if (!mine(r.p)) return refText(r);
    const [lo, hi] = spanOf(r, axis);
    if (lo < 0 && hi < 0) return refText(r);
    if (!r.z) return n < 0 && lo >= at && lo < end ? "#REF!" : withSpan(r, axis, first(lo), 0);
    const p = first(lo), q = hi < 0 ? hi : last(hi);
    return hi >= 0 && q < p ? "#REF!" : withSpan(r, axis, p, q);
  });
}
// Where row (or column) x goes when n of them starting at `from` are dropped in front of `to`.
export const moved = (x: number, from: number, n: number, to: number) =>
  x >= from && x < from + n ? (to > from ? to - n : to) + x - from : to > from ? (x >= from + n && x < to ? x - n : x) : x >= to && x < from ? x + n : x;
export function moveIn(f: string, axis: Axis, from: number, n: number, to: number, mine: (p: string) => boolean): string {
  const go = (x: number) => moved(x, from, n, to);
  return eachRef(f, (r) => {
    if (!mine(r.p)) return refText(r);
    const [lo, hi] = spanOf(r, axis);
    if (lo < 0 || hi < 0) return refText(r);
    if (!r.z) return withSpan(r, axis, go(lo), 0);
    // The range follows what stays in it; what was dragged clear of it is left out.
    let p = Infinity, q = -1, mp = Infinity, mq = -1;
    for (let x = lo; x <= hi; x++) {
      const y = go(x);
      if (x >= from && x < from + n) { mp = Math.min(mp, y); mq = Math.max(mq, y); } else { p = Math.min(p, y); q = Math.max(q, y); }
    }
    if (q < 0) { p = mp; q = mq; }
    else if (mq >= 0 && mp <= q + 1 && mq >= p - 1) { p = Math.min(p, mp); q = Math.max(q, mq); }
    return withSpan(r, axis, p, q);
  });
}

// ---------------------------------------------------------------------------
// Reading a formula
// ---------------------------------------------------------------------------

type Box = { tab: number; r1: number; c1: number; r2: number; c2: number };
function boxOf(r: Ref, x: Ctx): Box {
  const tab = r.p ? x.tabs.indexOf(tabName(r.p).toLowerCase()) : x.tab;
  if (tab < 0) throw new Bad("#REF!");
  const [R, C] = x.size(tab), z = r.z ?? r.a;
  const r1 = r.a.r < 0 ? 0 : r.a.r, c1 = r.a.c < 0 ? 0 : r.a.c, r2 = z.r < 0 ? Math.max(r1, R - 1) : z.r, c2 = z.c < 0 ? Math.max(c1, C - 1) : z.c;
  return { tab, r1: Math.min(r1, r2), c1: Math.min(c1, c2), r2: Math.max(r1, r2), c2: Math.max(c1, c2) };
}
function block(x: Ctx, tab: number, r1: number, c1: number, r2: number, c2: number): Arr {
  const size = (r2 - r1 + 1) * (c2 - c1 + 1);
  if (size > ROWS * COLS * 2) throw new Bad("#REF!");
  spend(size);
  const k = x.blocks && size > 50 ? `${tab}:${r1}:${c1}:${r2}:${c2}` : "", had = k && x.blocks!.get(k);
  if (had) return had;
  const out: Arr = [];
  for (let r = r1; r <= r2; r++) { const row: Val[] = []; for (let c = c1; c <= c2; c++) row.push(x.get(tab, r, c)); out.push(row); }
  if (k) x.blocks!.set(k, out);
  return out;
}
const refValue = (r: Ref, x: Ctx): V => { const b = boxOf(r, x); return r.z ? block(x, b.tab, b.r1, b.c1, b.r2, b.c2) : x.get(b.tab, b.r1, b.c1); };

const TOKEN = new RegExp(`\\s*(?:("(?:[^"]|"")*")|([A-Z][A-Z0-9_.]*)(?=\\s*\\()|(${REF})|(\\d+\\.?\\d*(?:E[-+]?\\d+)?|\\.\\d+)|(#(?:REF!|N/A|VALUE!|DIV/0!|NAME\\?|NUM!|ERROR!))|(<=|>=|<>|[-+*/^(),;:%&=<>{}])|(TRUE|FALSE)(?![A-Z0-9_])|([A-Z_][A-Z0-9_.]*))`, "iy");
type Tok = { k: "n" | "r" | "f" | "o" | "s" | "e" | "w"; t: string; ref?: Ref };
function tokens(src: string): Tok[] {
  const out: Tok[] = [], end = src.trimEnd().length;
  TOKEN.lastIndex = 0;
  let i = 0;
  while (i < end) {
    TOKEN.lastIndex = i;
    const k = TOKEN.exec(src);
    if (!k) throw new Bad("#ERROR!");
    i = TOKEN.lastIndex;
    // 3 is the whole cell name, 4 to 20 are its parts.
    if (k[1] !== undefined) out.push({ k: "s", t: k[1].slice(1, -1).replace(/""/g, '"') });
    else if (k[2] !== undefined) out.push({ k: "f", t: k[2].toUpperCase() });
    else if (k[3] !== undefined) out.push({ k: "r", t: k[3], ref: toRef(k, 3) });
    else if (k[21] !== undefined) out.push({ k: "n", t: k[21] });
    else if (k[22] !== undefined) out.push({ k: "e", t: k[22].toUpperCase() });
    else if (k[23] !== undefined) out.push({ k: "o", t: k[23] });
    else if (k[24] !== undefined) out.push({ k: "s", t: k[24].toUpperCase() });
    else out.push({ k: "w", t: k[25]!.toUpperCase() });
  }
  return out;
}
function plus(p: Val, q: Val, minus: boolean): Val {
  const x = typeof p === "string" && p !== "" && parseNum(p) === null ? momentOf(p) : null, y = typeof q === "string" && q !== "" && parseNum(q) === null ? momentOf(q) : null;
  if (x && y) {
    const n = minus ? x.n - y.n : x.n + y.n;
    // One date minus another is the days between; with times it's how long, as 2:30:00.
    if (minus && x.kind === "d" && y.kind === "d") return n;
    if (minus) return /[dz]/.test(x.kind) && /[tu]/.test(y.kind) ? momentText(n, "z") : momentText(n, "u");
    return momentText(n, /[dz]/.test(x.kind + y.kind) ? "z" : x.kind === "t" || y.kind === "t" ? "t" : "u");
  }
  if (x) { const n = x.n + num(q) * (minus ? -1 : 1); return momentText(n, x.kind === "d" && n % 1 ? "z" : x.kind); }
  if (y && !minus) { const n = y.n + num(p); return momentText(n, y.kind === "d" && n % 1 ? "z" : y.kind); }
  return minus ? num(p) - num(q) : num(p) + num(q);
}
function parse(src: string): Node {
  const toks = tokens(src);
  // Read into small functions first, worked out after, so the side of an IF that isn't used never counts.
  let i = 0;
  const is = (...t: string[]) => toks[i]?.k === "o" && t.includes(toks[i]!.t);
  const eat = (t: string) => { if (!is(t)) throw new Bad("#ERROR!"); i++; };
  const pair = (p: Node, q: Node, fn: (x: Val, y: Val) => Val): Node => ({ f: (x) => each([p.f(x), q.f(x)], fn as (...v: Val[]) => Val) });
  const compare = (): Node => { let p = join(); while (is("=", "<>", "<", ">", "<=", ">=")) { const op = toks[i++]!.t; p = pair(p, join(), (x, y) => yes(holds(op, order(x, y)))); } return p; };
  const join = (): Node => { let p = add(); while (is("&")) { i++; p = pair(p, add(), (x, y) => joined([text(x), text(y)])); } return p; };
  const add = (): Node => { let p = mul(); while (is("+", "-")) { const minus = toks[i++]!.t === "-"; p = pair(p, mul(), (x, y) => plus(x, y, minus)); } return p; };
  const mul = (): Node => { let p = power(); while (is("*", "/")) { const d = toks[i++]!.t === "/"; p = pair(p, power(), (x, y) => (d ? div(num(x), num(y)) : num(x) * num(y))); } return p; };
  const power = (): Node => { let p = unary(); while (is("^")) { i++; p = pair(p, unary(), (x, y) => { const n = num(x) ** num(y); if (!Number.isFinite(n)) throw new Bad("#NUM!"); return n; }); } return p; };
  const unary = (): Node => {
    if (is("-")) { i++; const p = unary(); return { f: (x) => each([p.f(x)], (v) => -num(v!)) }; }
    if (is("+")) { i++; return unary(); }
    let p = atom();
    while (is("%")) { i++; const q = p; p = { f: (x) => each([q.f(x)], (v) => num(v!) / 100) }; }
    return p;
  };
  const atom = (): Node => {
    const t = toks[i];
    if (!t) throw new Bad("#ERROR!");
    if (t.k === "n") { i++; const n = Number(t.t); return { f: () => n }; }
    if (t.k === "s") { i++; return { f: () => t.t }; }
    if (t.k === "e") { i++; return { f: () => { throw new Bad(t.t); } }; }
    if (t.k === "r") { i++; const ref = t.ref!; return { ref, f: (x) => refValue(ref, x) }; }
    if (t.k === "w") { i++; return { f: (x) => { return named(t.t, x); } }; }
    if (t.k === "f") { i++; return call(t.t); }
    if (is("{")) {
      i++;
      const rows: Node[][] = [[]];
      for (;;) { rows[rows.length - 1]!.push(compare()); if (is(",")) i++; else if (is(";")) { i++; rows.push([]); } else break; }
      eat("}");
      return { f: (x) => { const out = rows.flatMap((r) => { const as = r.map((n) => arr(n.f(x))), h = as[0]!.length; if (as.some((q) => q.length !== h)) throw new Bad("#VALUE!"); return Array.from({ length: h }, (_, j) => as.flatMap((q) => q[j]!)); }); if (out.some((r) => r.length !== out[0]!.length)) throw new Bad("#VALUE!"); return out; } };
    }
    eat("(");
    const v = compare();
    eat(")");
    return { f: v.f };
  };
  const call = (name: string): Node => {
    const fn = Object.hasOwn(LIB, name) ? LIB[name]! : null;
    if (!fn) throw new Bad("#NAME?");
    const args: Node[] = [];
    eat("(");
    if (!is(")"))
      for (;;) {
        args.push(is(",", ";", ")") ? { f: () => "" } : compare()); // IF(A1,,5): an empty part
        if (is(",", ";")) i++;
        else break;
      }
    eat(")");
    if (args.length < fn.lo || args.length > fn.hi) throw new Bad("#N/A");
    if (fn.how === "l") return { f: (x) => fn.f(args as never[], x) };
    if (fn.how === "s") return { f: (x) => fn.f(args.map((n) => n.f(x)) as never[], x) };
    // A cell's own words are skipped in SUM; words typed into it are an error. So cells come as blocks.
    return { f: (x) => fn.f(args.map((n) => { const v = n.f(x); return n.ref && !Array.isArray(v) ? [[v]] : v; }) as never[], x) };
  };
  const go = compare();
  if (i < toks.length) throw new Bad("#ERROR!");
  return go;
}
// A name stands for cells, never for a formula: names inside names could go on for ever.
const named = (name: string, x: Ctx): V => {
  const to = x.names[name], n = to ? nodeOf(`=${to}`) : null;
  if (!n || (!n.ref && !to!.includes("#REF!"))) throw new Bad("#NAME?");
  return n.f(x);
};
const kept = new Map<string, Node>();
function nodeOf(f: string): Node {
  let n = kept.get(f);
  if (n) return n;
  try { n = parse(f.slice(1)); } catch (e) { const m = e instanceof Bad ? e.message : "#ERROR!"; n = { f: () => { throw new Bad(m); } }; }
  if (kept.size > 6000) kept.clear();
  kept.set(f, n);
  return n;
}

// ---------------------------------------------------------------------------
// Working out every tab
// ---------------------------------------------------------------------------

export type Spill = Record<string, [number, number]>; // where a formula filled more than its own cell: rows, columns
export type Worked = { v: string[][]; x: Spill };
const MAX_READS = 12_000_000;
export function computeTabs(tabs: { name?: string; m: string[][] }[], names: Record<string, string> = {}): Worked[] {
  if (!tabs.some((t) => t.m.some((r) => r.some((c) => isFormula(c) || c.startsWith("'="))))) return tabs.map((t) => ({ v: t.m, x: {} }));
  // Every plain cell read once (null: a formula). '=words is text that starts with an equals sign.
  const plain = tabs.map(({ m }) => m.map((row) => row.map((t): Val | null => (isFormula(t) ? null : t.startsWith("'=") ? t.slice(1) : t.trim() === "" ? "" : t === "true" || t === "True" ? "TRUE" : parseNum(t) ?? t))));
  const sizes = tabs.map(({ m }) => [m.length, m[0]?.length ?? 0] as [number, number]);
  const low = tabs.map((t, i) => (t.name || `Sheet${i + 1}`).toLowerCase());
  const caps = Object.fromEntries(Object.entries(names).map(([k, v]) => [k.toUpperCase(), v]));
  let over = tabs.map(() => new Map<string, Val>()), memo = new Map<string, V>(), fills: Spill[] = tabs.map(() => ({})), reads = 0;
  fuel = WORK;
  const blocked = new Set<string>();
  const busy = new Set<string>();
  const work = (tab: number, r: number, c: number): V => {
    const k = `${tab}:${r}:${c}`, done = memo.get(k);
    if (done !== undefined) return done;
    if (busy.has(k) || busy.size > 1200) return "#LOOP!";
    busy.add(k);
    let v: V;
    try { v = nodeOf(tabs[tab]!.m[r]![c]!).f({ get, tab, tabs: low, size: (t) => sizes[t]!, names: caps, at: [r, c], formula: (t, y, x) => isFormula(tabs[t]?.m[y]?.[x] ?? "") }); }
    catch (e) { v = e instanceof Bad ? e.message : "#ERROR!"; }
    busy.delete(k);
    if (typeof v === "number" && !Number.isFinite(v)) v = "#NUM!";
    if (Array.isArray(v) && v.length === 1 && v[0]!.length === 1) v = v[0]![0]!;
    memo.set(k, v);
    return v;
  };
  const get = (tab: number, r: number, c: number): Val => {
    if (++reads > MAX_READS) throw new Bad("#ERROR!");
    const p = plain[tab]?.[r]?.[c];
    if (p === undefined || p === "") return over[tab]?.get(`${r}:${c}`) ?? "";
    if (p !== null) return p;
    const v = work(tab, r, c);
    return Array.isArray(v) ? (blocked.has(`${tab}:${r}:${c}`) ? "#REF!" : v[0]?.[0] ?? "") : v;
  };
  // A result that fills cells can feed other formulas, so go round until nothing moves (a few times at most).
  for (let round = 0; round < 6; round++) {
    memo = new Map();
    const next = tabs.map(() => new Map<string, Val>()), nextFills: Spill[] = tabs.map(() => ({})), was = blocked.size;
    tabs.forEach(({ m }, tab) => m.forEach((row, r) => row.forEach((t, c) => {
      if (!isFormula(t)) return;
      const v = work(tab, r, c);
      if (!Array.isArray(v)) return;
      const h = Math.min(v.length, ROWS + 1 - r), w = Math.min(width(v), COLS - c), to = next[tab]!;
      let free = true;
      for (let y = 0; y < h && free; y++) for (let x = 0; x < w; x++) if ((y || x) && ((plain[tab]![r + y]?.[c + x] ?? "") !== "" || to.has(`${r + y}:${c + x}`))) { free = false; break; }
      if (!free) { blocked.add(`${tab}:${r}:${c}`); return; }
      nextFills[tab]![`${r}:${c}`] = [h, w];
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (y || x) to.set(`${r + y}:${c + x}`, v[y]![x] ?? "");
    })));
    const still = was === blocked.size && next.every((n, t) => n.size === over[t]!.size && [...n].every(([k, v]) => over[t]!.get(k) === v));
    over = next;
    fills = nextFills;
    if (still) break;
  }
  const out = (v: Val) => (typeof v === "number" ? (Number.isFinite(v) ? plainNum(v) : "#NUM!") : v);
  return tabs.map(({ m }, tab) => {
    let v = m.map((row, r) => (row.some((t) => isFormula(t) || t.startsWith("'=")) ? row.map((t, c) => (isFormula(t) ? (() => { try { return out(get(tab, r, c)); } catch (e) { return e instanceof Bad ? e.message : "#ERROR!"; } })() : t.startsWith("'=") ? t.slice(1) : t)) : row));
    if (over[tab]!.size) {
      const keys = [...over[tab]!.keys()].map((k) => k.split(":").map(Number) as [number, number]);
      const h = Math.max(m.length, ...keys.map((k) => k[0] + 1)), w = Math.max(m[0]?.length ?? 0, ...keys.map((k) => k[1] + 1));
      v = Array.from({ length: h }, (_, r) => Array.from({ length: w }, (_x, c) => v[r]?.[c] || out(over[tab]!.get(`${r}:${c}`) ?? "")));
    }
    return { v, x: fills[tab]! };
  });
}
// Does a named range stand for cells, and nothing else ("Budget!A1:B9")?
export function rangeOk(t: string): boolean {
  try { return !!nodeOf(`=${t}`).ref; } catch { return false; }
}
// Formulas one at a time, against what the tabs already show (custom rules for conditional formatting). All the asks
// together have one limit, and cells and whole ranges read once are kept, so a rule on many cells stays quick.
export function asker(tabs: { name?: string; v: string[][] }[], names: Record<string, string> = {}): (f: string, tab: number, r: number, c: number) => string {
  const caps = Object.fromEntries(Object.entries(names).map(([k, v]) => [k.toUpperCase(), v])), low = tabs.map((t, i) => (t.name || `Sheet${i + 1}`).toLowerCase());
  const cells = tabs.map(() => new Map<number, Val>()), blocks = new Map<string, Arr>(), answers = new Map<string, string>();
  const get = (t: number, y: number, x: number): Val => {
    const k = y * 1000 + x, had = cells[t]?.get(k);
    if (had !== undefined) return had;
    const q = tabs[t]?.v[y]?.[x] ?? "", v = q.trim() === "" ? "" : parseNum(q) ?? q;
    cells[t]?.set(k, v);
    return v;
  };
  let left = WORK;
  return (f, tab, r, c) => {
    // The same words give the same answer, unless they're about the cell itself.
    const k = `${tab}:${/\b(ROW|COLUMN|RAND|RANDBETWEEN)\(/i.test(f) ? `${r}:${c}` : ""}:${f}`, had = answers.get(k);
    if (had !== undefined) return had;
    fuel = left;
    let out: string;
    try {
      spend(50);
      const v = one(nodeOf(f).f({ get, tab, tabs: low, size: (t) => [tabs[t]!.v.length, tabs[t]!.v[0]?.length ?? 0], names: caps, at: [r, c], formula: () => false, blocks }));
      out = typeof v === "number" ? plainNum(v) : v;
    } catch (e) { out = e instanceof Bad ? e.message : "#ERROR!"; }
    left = fuel;
    answers.set(k, out);
    return out;
  };
}

// ---------------------------------------------------------------------------
// For the Excel download
// ---------------------------------------------------------------------------

const NOT_EXCEL = new Set(["JOIN", "SPLIT", "COUNTUNIQUE", "ARRAYFORMULA", "ARRAY_CONSTRAIN", "FLATTEN", "REGEXMATCH", "REGEXREPLACE", "REGEXEXTRACT", "ISDATE", "ISEMAIL", "ISURL", "PIVOT", "SORTN", "POW", "UNIQUE", "SORT", "FILTER", "TRANSPOSE", "SEQUENCE", "VSTACK", "HSTACK", "TOCOL", "TOROW", "HYPERLINK"]);
const NEWER = /\b(IFS|SWITCH|TEXTJOIN|CONCAT|MAXIFS|MINIFS|XLOOKUP|XMATCH|IFNA|XOR|DAYS|ISOWEEKNUM|ISFORMULA|STDEV\.S|STDEV\.P|VAR\.S|VAR\.P|RANK\.EQ|PERCENTILE\.INC|QUARTILE\.INC|PERCENTRANK\.INC|CEILING\.MATH|FLOOR\.MATH)(?=\()/g;
// As Excel wants it: no =, commas between the parts (not inside words in quotes).
export const excelFormula = (f: string) => outside(f.slice(1), (x) => x.toUpperCase().replace(/;/g, ",").replace(NEWER, "_xlfn.$1"));
// Would Excel read it too, and give one answer? Anything else goes in as its value.
export function formulaOk(f: string): boolean {
  try {
    const t = tokens(f.slice(1));
    if (t.some((x) => x.k === "w" || x.k === "e" || (x.k === "f" && (NOT_EXCEL.has(x.t) || !Object.hasOwn(LIB, x.t))) || (x.k === "o" && x.t === "{") || (x.ref?.z && (x.ref.a.r < 0) !== (x.ref.z.r < 0)))) return false;
    parse(f.slice(1));
    return true;
  } catch { return false; }
}
// Only functions this sheet has?
export function formulaKnown(f: string): boolean {
  try { return tokens(f.slice(1)).every((x) => x.k !== "f" || Object.hasOwn(LIB, x.t)) && (parse(f.slice(1)), true); } catch { return false; }
}
