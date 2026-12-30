// The Notebook's sheets (the same code as AdmitMD's, rebuilt Dec 29), kept the way Google Sheets keeps them: tabs, looks, number formats, formulas, merged cells, filters, rules and charts.
// Used by the editor (SheetGrid), the server's checks and the downloads. The formulas themselves are in ./formulas.
//
// What's saved stays { cols, rows } of plain text (cols is row 1), so anything that only reads those (the phone app)
// keeps working: a formula's cell holds its worked-out value there, and the formula itself sits in fmt.f. The first tab
// is the sheet itself; the others are in `more`.
import { adjust, asker, cellName, colName, computeTabs, COLS, dayNo, eachRef, isErr, isFormula, momentOf, momentText, MONTHS, moved, moveIn, moveRefs, parseDate, parseNum, passes, pattern, refText, rangeOk, RULES, tabName, tabRef, type Ref, type Spill, type Worked } from "./formulas";
export { AGGS, cellName, colName, dayNo, eachRef, excelFormula, fnHelp, formulaKnown, formulaOk, FUNCS, isErr, isFormula, momentOf, moveRefs, parseDate, parseNum, pattern, RULES, tabName, tabRef, tidyFormula, upper, type Worked } from "./formulas";

export type NumFmt = "n" | "p" | "u" | "d" | "x" | "a" | "c" | "s" | "t" | "z" | "h" | "k";
// b i u s: bold, italic, underline, strikethrough. tc bg: a color's name or #hex. al va: across and up-down. nf d np: number
// format, decimals, own pattern. w: wrap, cl: cut off at the edge (neither: words run on into empty cells).
// cb: checkbox, dd: dropdown (its place in fmt.o), vr: what may be typed (its place in fmt.vr). ff fs: font and size in points.
// bd bs bc: which borders (t r b l), their style (1 thin, 2 thick, 3 dashed, 4 dotted, 5 double) and color. ln: link, nt: note.
export type CellFmt = {
  b?: 1; i?: 1; u?: 1; s?: 1; tc?: string; bg?: string; al?: "l" | "c" | "r"; va?: "t" | "m" | "b"; nf?: NumFmt; d?: number; np?: string; w?: 1; cl?: 1; cb?: 1; dd?: number; vr?: number;
  ff?: string; fs?: number; bd?: string; bs?: number; bc?: string; ln?: string; nt?: string;
};
export type Area = [number, number, number, number]; // first row, first column, last row, last column
// Conditional formatting. op: one of RULES, "fx" (a formula in a), "scale" (cs: the low, middle and high colors) or "band" (cs: heading, odd, even).
export type Rule = { b: Area; op: string; a?: string; z?: string; f?: CellFmt; cs?: string[] };
export type Check = { op: string; a?: string; z?: string; no?: 1; tip?: string }; // no: refuse anything else (otherwise it's marked)
export type ChartKind = "col" | "bar" | "line" | "area" | "pie" | "dots";
export type Chart = { k: ChartKind; b: Area; t?: string; x: number; y: number; w: number; h: number; st?: 1 };
export type ColFilter = { v?: string[]; k?: [string, string, string] }; // v: the values that are off. k: a rule to pass
export type Filter = { r: number; c1: number; c2: number; h?: Record<string, ColFilter> };
// What a tab has besides its cells. z: rows and columns that stay put (missing: the older look, row 1 bold and staying put).
// g: merged cells. hr hc: hidden. gl: 0 without gridlines. tab: the tab's color. oc: the dropdowns' colors.
export type Extras = { z?: [number, number]; g?: Area[]; hr?: number[]; hc?: number[]; fl?: Filter; cf?: Rule[]; vr?: Check[]; oc?: string[][]; ch?: Chart[]; gl?: 0; tab?: string };
// Keys are "row:col", counting from 0 with the column names as row 0. f: [formula, the value it had]. If the cell's
// text is no longer that value (changed somewhere that doesn't know formulas), the text wins.
// n: how many rows there were when it was saved. o: the dropdown lists. x: where formulas filled more cells.
// e: made by an editor that knows all of this (never kept; without it, what the older one didn't know is put back).
// A checkbox (cb) keeps TRUE or FALSE as its text, as Google Sheets does.
export type SheetFmt = Extras & { c?: Record<string, CellFmt>; f?: Record<string, [string, string]>; w?: Record<string, number>; h?: Record<string, number>; o?: string[][]; x?: Spill; n?: number; e?: number };
export type SheetData = { cols: string[]; rows: string[][]; fmt?: SheetFmt; name?: string; more?: SheetData[]; nr?: Record<string, string> };
export type SheetLimits = { cols: number; rows: number; cell: number; head: number };
export const NB_SHEET_MAX: SheetLimits = { cols: 52, rows: 1999, cell: 5000, head: 5000 };
const MAX_FORMULAS = 20000;
const MAX_FORMULA = 2000;
export const MAX_TABS = 20;
const EXTRAS = ["z", "g", "hr", "hc", "fl", "cf", "vr", "oc", "ch", "gl", "tab"] as const;

// Text colors (hex) and cell colors (hex), by name. Any other color is saved as #hex.
export const TEXT_COLORS: Record<string, [string, string]> = {
  red: ["Red", "#b3261e"], orange: ["Orange", "#b35309"], green: ["Green", "#1f7a45"], blue: ["Blue", "#1f5fa8"], purple: ["Purple", "#6b3fa0"], gray: ["Gray", "#66716b"],
};
export const FILL_COLORS: Record<string, [string, string]> = {
  yellow: ["Yellow", "#fff3b8"], green: ["Green", "#d5eedd"], blue: ["Blue", "#d6e6f8"], pink: ["Pink", "#fadbe3"], orange: ["Orange", "#fde2c4"], purple: ["Purple", "#e7dcf5"], gray: ["Gray", "#e4e8e6"],
};
const HEX = /^#[0-9a-f]{6}$/i;
export const inkOf = (f?: CellFmt): string | undefined => (f?.tc ? (HEX.test(f.tc) ? f.tc : TEXT_COLORS[f.tc]?.[1]) : undefined);
export const fillOf = (f?: CellFmt): string | undefined => (f?.bg ? (HEX.test(f.bg) ? f.bg : FILL_COLORS[f.bg]?.[1]) : undefined);
export const isDark = (hex: string) => { const n = parseInt(hex.slice(1), 16); return ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 < 140; };
export const FONTS: Record<string, [string, string]> = {
  arial: ["Arial", "Arial, Helvetica, sans-serif"], verdana: ["Verdana", "Verdana, Geneva, sans-serif"], trebuchet: ["Trebuchet MS", "'Trebuchet MS', sans-serif"], georgia: ["Georgia", "Georgia, serif"],
  times: ["Times New Roman", "'Times New Roman', Times, serif"], garamond: ["Garamond", "Garamond, 'EB Garamond', serif"], courier: ["Courier New", "'Courier New', Courier, monospace"], comic: ["Comic Sans MS", "'Comic Sans MS', 'Comic Sans', cursive"], impact: ["Impact", "Impact, sans-serif"],
};

// ---------------------------------------------------------------------------
// The editor's view: every tab as one block of text, row 1 included, with formulas in place
// ---------------------------------------------------------------------------

export type Sh = { m: string[][]; c: Record<string, CellFmt>; w: Record<string, number>; h: Record<string, number>; o?: string[][]; x?: Extras; name?: string; rest?: Pick<SheetData, "more" | "nr"> };
export type Book = { tabs: Sh[]; nr: Record<string, string> };
const some = (o: object) => Object.keys(o).length > 0;
export const compute = (m: string[][]): string[][] => computeTabs([{ m }])[0]!.v;
export const computeBook = (b: Book): Worked[] => computeTabs(b.tabs, b.nr);
export const nameOf = (t: { name?: string }, i: number) => t.name || `Sheet${i + 1}`;

export function toSheet(g: SheetData): Sh {
  const n = g.cols.length;
  const m = [g.cols, ...g.rows.map((r) => (r.length === n ? r : g.cols.map((_, j) => r[j] ?? "")))];
  const own = new Set<number>();
  const set = (r: number, c: number, t: string) => { if (!own.has(r)) { m[r] = [...m[r]!]; own.add(r); } m[r]![c] = t; };
  // What a formula filled in isn't typed text: it's worked out again.
  for (const [k, [h, w]] of Object.entries(g.fmt?.x ?? {})) {
    const [r, c] = k.split(":").map(Number) as [number, number];
    if (g.fmt?.f?.[k]?.[1] !== m[r]?.[c]) continue;
    for (let y = r; y < r + h && y < m.length; y++) for (let x = c; x < c + w && x < n; x++) if (y !== r || x !== c) set(y, x, "");
  }
  for (const [k, [f, val]] of Object.entries(g.fmt?.f ?? {})) {
    const [r, c] = k.split(":").map(Number) as [number, number];
    if (m[r]?.[c] === val) set(r, c, f);
  }
  // Older plain words that start with = but can't be a formula are just words.
  m.forEach((row, r) => row.forEach((t, c) => { if (isFormula(t) && !formulaSafe(t)) set(r, c, `'${t}`); }));
  const x = Object.fromEntries(EXTRAS.filter((k) => g.fmt?.[k] !== undefined).map((k) => [k, g.fmt![k]])) as Extras;
  return { m, c: g.fmt?.c ?? {}, w: g.fmt?.w ?? {}, h: g.fmt?.h ?? {}, o: g.fmt?.o ?? [], ...(some(x) ? { x } : {}), ...(g.name ? { name: g.name } : {}), ...(g.more?.length || g.nr ? { rest: { more: g.more, nr: g.nr } } : {}) };
}
function pack(s: Sh, { v, x }: Worked): SheetData {
  const f: Record<string, [string, string]> = {};
  if (v !== s.m) s.m.forEach((row, r) => row.forEach((t, c) => { if (isFormula(t) || t.startsWith("'=")) f[`${r}:${c}`] = [t, v[r]![c]!]; }));
  const fmt: SheetFmt = { ...s.x, ...(some(s.c) ? { c: s.c } : {}), ...(some(f) ? { f } : {}), ...(some(s.w) ? { w: s.w } : {}), ...(some(s.h) ? { h: s.h } : {}), ...(s.o?.length ? { o: s.o } : {}), ...(some(x) ? { x } : {}), n: Math.max(0, v.length - 1), e: 2 };
  return { cols: v[0] ?? [], rows: v.slice(1), fmt, ...(s.name ? { name: s.name } : {}) };
}
export function toBook(g: SheetData): Book {
  const first = toSheet(g);
  delete first.rest;
  return { tabs: [first, ...(g.more ?? []).map(toSheet)], nr: g.nr ?? {} };
}
export function fromBook(b: Book, worked = computeBook(b)): SheetData {
  const [first, ...more] = b.tabs.map((t, i) => pack(t, worked[i]!));
  return { ...first!, more, ...(some(b.nr) ? { nr: b.nr } : {}) };
}
export const fromSheet = (s: Sh): SheetData => fromBook({ tabs: [s, ...(s.rest?.more ?? []).map(toSheet)], nr: s.rest?.nr ?? {} });
// Each tab as a sheet of its own.
export const tabsOf = (g: SheetData): { name: string; grid: SheetData }[] => { const { more, nr: _nr, ...first } = g; return [first, ...(more ?? [])].map((t, i) => ({ name: nameOf(t, i), grid: t })); };
// Row 1 is bold in sheets from before Dec 29, which didn't say what stays put.
export const boldTop = (x?: Extras) => !x?.z;
export const freezeOf = (x?: Extras): [number, number] => x?.z ?? [1, 0];

// ---------------------------------------------------------------------------
// How a cell reads
// ---------------------------------------------------------------------------

export const decimalsOf = (f: CellFmt | undefined) => f?.d ?? (f?.nf === "p" || f?.nf === "c" ? 0 : 2);
// How a cell's value reads on the screen and in the downloads.
export function show(t: string, f: CellFmt | undefined): string {
  if (f?.cb) return t === "TRUE" ? "TRUE" : !t || t === "FALSE" ? "FALSE" : t;
  if (!t || !f?.nf || f.nf === "x") return t;
  if (f.nf === "k") return f.np ? pattern(t, f.np) : t;
  const n = parseNum(t);
  if (f.nf === "d" || f.nf === "t" || f.nf === "z" || f.nf === "h") {
    // A plain number is a date only when it could be one people use.
    const m = n !== null ? (f.nf === "t" || f.nf === "h" || n >= 20000 ? { n, kind: "z" } : null) : momentOf(t);
    if (!m || m.n > 2958465 || (f.nf === "d" && /[tu]/.test(m.kind))) return t;
    if (f.nf === "h") return momentText(m.n, "u");
    if (f.nf === "t") return momentText(((m.n % 1) + 1) % 1, "t");
    const d = new Date((Math.floor(m.n) - 25569) * 86400000), day = `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
    return f.nf === "z" ? `${day} ${momentText(((m.n % 1) + 1) % 1, "t")}` : day;
  }
  if (n === null) return t;
  const d = decimalsOf(f);
  const num = (x: number) => x.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
  if (f.nf === "p") return `${num(n * 100)}%`;
  if (f.nf === "s") return pattern(n, `0${d ? `.${"0".repeat(d)}` : ""}E+00`);
  if (f.nf === "a") return n === 0 ? "$ -" : n < 0 ? `$ (${num(-n)})` : `$ ${num(n)}`;
  return f.nf === "u" || f.nf === "c" ? `${n < 0 ? "-" : ""}$${num(Math.abs(n))}` : num(n);
}
export const alignOf = (t: string, f: CellFmt | undefined): "l" | "c" | "r" => f?.al ?? (f?.cb ? "c" : f?.nf === "x" ? "l" : parseNum(t) !== null || (t.length < 32 && momentOf(t)) ? "r" : isErr(t) || t === "TRUE" || t === "FALSE" ? "c" : "l");
// A web address people typed, made safe to open. Anything but a web page or an email is dropped.
export function linkOf(t: string): string | null {
  const x = t.trim();
  if (!x || x.length > 2000 || /\s/.test(x)) return null;
  if (/^[^\s@/:]+@[^\s@/]+\.[^\s@/]+$/.test(x)) return `mailto:${x}`;
  try { const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(x) && !/^[\w.-]+:\d/.test(x) ? x : `https://${x}`); return ["http:", "https:", "mailto:"].includes(u.protocol) && (u.protocol === "mailto:" || u.hostname.includes(".")) ? u.href : null; } catch { return null; }
}

// Rows that aren't shown: hidden by hand, and left out by the filter.
export const filterPasses = (x: ColFilter, t: string, f?: CellFmt) => !(x.v?.length && x.v.includes(show(t, f))) && !(x.k && !passes(x.k[0], x.k[1], x.k[2], t));
export function rowsOff(s: Sh, v: string[][]): Set<number> {
  const off = new Set(s.x?.hr ?? []), fl = s.x?.fl, on = Object.entries(fl?.h ?? {}).filter(([, x]) => x.v?.length || x.k);
  if (fl && on.length) for (let r = fl.r + 1; r < v.length; r++) if (!on.every(([c, x]) => filterPasses(x, v[r]![+c] ?? "", s.c[`${r}:${c}`]))) off.add(r);
  return off;
}
// What conditional formatting adds, by cell. The first rule in the list wins.
const mix = (p: string, q: string, k: number) => { const n = (h: string, i: number) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16); return `#${[0, 1, 2].map((i) => Math.round(n(p, i) + (n(q, i) - n(p, i)) * k).toString(16).padStart(2, "0")).join("")}`; };
export function ruleLooks(tab: number, b: Book, worked: Worked[]): Record<string, CellFmt> {
  const out: Record<string, CellFmt> = {}, s = b.tabs[tab]!, v = worked[tab]!.v;
  const ask = asker(b.tabs.map((x, i) => ({ name: nameOf(x, i), v: worked[i]!.v })), b.nr);
  for (const q of s.x?.cf ?? []) {
    const [r1, c1, r2, c2] = q.b;
    const add = (r: number, c: number, f: CellFmt) => { const k = `${r}:${c}`; out[k] = { ...f, ...out[k] }; };
    if (q.op === "scale") {
      const xs: number[] = [];
      for (let r = r1; r <= r2 && r < v.length; r++) for (let c = c1; c <= c2; c++) { const n = parseNum(v[r]![c] ?? ""); if (n !== null) xs.push(n); }
      if (!xs.length) continue;
      const lo = xs.reduce((p, x) => Math.min(p, x)), hi = xs.reduce((p, x) => Math.max(p, x)), cs = q.cs ?? [];
      for (let r = r1; r <= r2 && r < v.length; r++) for (let c = c1; c <= c2; c++) {
        const n = parseNum(v[r]![c] ?? "");
        if (n === null || cs.length < 2) continue;
        const at = (hi === lo ? 0.5 : (n - lo) / (hi - lo)) * (cs.length - 1), i = Math.min(cs.length - 2, Math.floor(at));
        add(r, c, { bg: mix(cs[i]!, cs[i + 1]!, at - i) });
      }
    } else if (q.op === "band") {
      const [head, odd, even] = q.cs ?? [];
      for (let r = r1; r <= r2; r++) { const bg = r === r1 && head ? head : (r - r1) % 2 ? odd : even; if (bg) for (let c = c1; c <= c2; c++) add(r, c, { bg, ...(r === r1 && head ? { b: 1 as const, ...(isDark(head) ? { tc: "#ffffff" } : {}) } : {}) }); }
    } else for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) {
      const t = v[r]?.[c] ?? "";
      if (q.op === "fx" ? /^(TRUE|-?[1-9.]\S*)$/.test(ask(moveRefs(q.a ?? "", r - r1, c - c1), tab, r, c)) : passes(q.op, q.a ?? "", q.z ?? "", t)) add(r, c, q.f ?? {});
    }
  }
  return out;
}
export const checkOk = (k: Check, t: string) => !t.trim() || (k.op === "email" ? /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(t.trim()) : k.op === "url" ? linkOf(t) !== null && !t.includes("@") : k.op === "date" ? /[dz]/.test(momentOf(t)?.kind ?? "") : k.op === "num" ? parseNum(t) !== null : passes(k.op, k.a ?? "", k.z ?? "", t));
export const CHECKS: Record<string, { label: string; need: 0 | 1 | 2 }> = { date: { label: "Is a Valid Date", need: 0 }, num: { label: "Is a Number", need: 0 }, email: { label: "Is an Email", need: 0 }, url: { label: "Is a Web Link", need: 0 }, ...Object.fromEntries(Object.entries(RULES).filter(([k]) => k !== "empty" && k !== "full")) };

// ---------------------------------------------------------------------------
// Adding, removing, moving and growing
// ---------------------------------------------------------------------------

type Axis = "r" | "c";
const mapF = (m: string[][], fn: (t: string) => string) => m.map((row) => (row.some(isFormula) ? row.map((t) => (isFormula(t) ? fn(t) : t)) : row));
const mineOf = (s: { name?: string }) => (p: string) => !p || (!!s.name && tabName(p).toLowerCase() === s.name.toLowerCase());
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
// A block of cells moves the way a formula's range does.
function areaBy(b: Area, fn: (f: string) => string): Area | null {
  let out: Area | null = null;
  eachRef(fn(`=${cellName(b[0], b[1])}:${cellName(b[2], b[3])}`), (r: Ref) => { out = [r.a.r, r.a.c, (r.z ?? r.a).r, (r.z ?? r.a).c]; return ""; });
  return out;
}
// Merges, filters, rules, charts and hidden lines go along. go: where one line went (null: it's gone).
function extrasBy(x: Extras | undefined, axis: Axis, go: (i: number) => number | null, fn: (f: string) => string): Extras | undefined {
  if (!x) return x;
  const areas = <T extends { b: Area }>(list?: T[]) => list?.flatMap((q) => { const b = areaBy(q.b, fn); return b ? [{ ...q, b }] : []; });
  const lines = (list?: number[]) => list?.flatMap((i) => go(i) ?? []).sort((p, q) => p - q);
  const out: Extras = { ...x };
  if (x.g) out.g = x.g.flatMap((b) => { const q = areaBy(b, fn); return q && (q[0] < q[2] || q[1] < q[3]) ? [q] : []; });
  if (x.cf) out.cf = areas(x.cf);
  if (x.ch) out.ch = areas(x.ch);
  if (axis === "r" && x.hr) out.hr = lines(x.hr);
  if (axis === "c" && x.hc) out.hc = lines(x.hc);
  if (x.fl) {
    const b = areaBy([x.fl.r, x.fl.c1, x.fl.r, x.fl.c2], fn);
    if (!b) delete out.fl;
    else out.fl = { r: b[0], c1: b[1], c2: b[3], ...(x.fl.h ? { h: axis === "r" ? x.fl.h : Object.fromEntries(Object.entries(x.fl.h).flatMap(([c, q]) => { const to = go(+c); return to === null ? [] : [[to, q]]; })) } : {}) };
  }
  return out;
}
const shifted = (at: number, n: number) => (i: number) => (n < 0 && i >= at && i < at - n ? null : i >= at ? i + n : i);
const more = (s: Sh, axis: Axis, at: number, n: number) => (s.x ? { x: extrasBy(s.x, axis, shifted(at, n), (f) => adjust(f, axis, at, n, () => true)) } : {});
export function insertRows(s: Sh, at: number, n: number): Sh {
  const m = mapF(s.m, (f) => adjust(f, "r", at, n, mineOf(s)));
  m.splice(at, 0, ...Array.from({ length: n }, () => (s.m[0] ?? []).map(() => "")));
  return { ...s, m, c: shiftKeys(s.c, "r", at, n), h: shiftKeys(s.h, "only", at, n), ...more(s, "r", at, n) };
}
export function deleteRows(s: Sh, at: number, n: number): Sh {
  const m = s.m.filter((_, r) => r < at || r >= at + n);
  return { ...s, m: mapF(m, (f) => adjust(f, "r", at, -n, mineOf(s))), c: shiftKeys(s.c, "r", at, -n), h: shiftKeys(s.h, "only", at, -n), ...more(s, "r", at, -n) };
}
export function insertCols(s: Sh, at: number, n: number): Sh {
  const m = mapF(s.m, (f) => adjust(f, "c", at, n, mineOf(s))).map((row) => [...row.slice(0, at), ...Array.from({ length: n }, () => ""), ...row.slice(at)]);
  return { ...s, m, c: shiftKeys(s.c, "c", at, n), w: shiftKeys(s.w, "only", at, n), ...more(s, "c", at, n) };
}
export function deleteCols(s: Sh, at: number, n: number): Sh {
  const m = s.m.map((row) => row.filter((_, c) => c < at || c >= at + n));
  return { ...s, m: mapF(m, (f) => adjust(f, "c", at, -n, mineOf(s))), c: shiftKeys(s.c, "c", at, -n), w: shiftKeys(s.w, "only", at, -n), ...more(s, "c", at, -n) };
}
const moveKeys = <T,>(o: Record<string, T>, i: number, go: (x: number) => number): Record<string, T> =>
  Object.fromEntries(Object.entries(o).map(([k, v]) => { const p = k.split(":").map(Number); p[i] = go(p[i]!); return [p.join(":"), v]; }));
// n rows (or columns) from `from`, dropped in front of `to`. Looks, sizes and formulas go along.
export function moveRows(s: Sh, from: number, n: number, to: number): Sh {
  if (to >= from && to <= from + n) return s;
  const go = (x: number) => moved(x, from, n, to);
  const m: string[][] = [];
  mapF(s.m, (f) => moveIn(f, "r", from, n, to, mineOf(s))).forEach((row, r) => (m[go(r)] = row));
  return { ...s, m, c: moveKeys(s.c, 0, go), h: moveKeys(s.h, 0, go), ...(s.x ? { x: extrasBy(s.x, "r", go, (f) => moveIn(f, "r", from, n, to, () => true)) } : {}) };
}
export function moveCols(s: Sh, from: number, n: number, to: number): Sh {
  if (to >= from && to <= from + n) return s;
  const go = (x: number) => moved(x, from, n, to);
  const m = mapF(s.m, (f) => moveIn(f, "c", from, n, to, mineOf(s))).map((row) => { const out: string[] = []; row.forEach((t, c) => (out[go(c)] = t)); return out; });
  return { ...s, m, c: moveKeys(s.c, 1, go), w: moveKeys(s.w, 0, go), ...(s.x ? { x: extrasBy(s.x, "c", go, (f) => moveIn(f, "c", from, n, to, () => true)) } : {}) };
}
// The other tabs' formulas and the named ranges follow a change to tab i.
export type Change = { axis: Axis; at: number; n: number } | { axis: Axis; from: number; n: number; to: number };
export function follow(b: Book, i: number, next: Sh, ch: Change[]): Book {
  const me = nameOf(b.tabs[i]!, i).toLowerCase(), mine = (p: string) => !!p && tabName(p).toLowerCase() === me;
  const fix = (f: string) => ch.reduce((t, q) => ("at" in q ? adjust(t, q.axis, q.at, q.n, mine) : moveIn(t, q.axis, q.from, q.n, q.to, mine)), f);
  return { tabs: b.tabs.map((t, j) => (j === i ? { ...next, m: mapF(next.m, (f) => (f.includes("!") && !next.name ? fix(f) : f)) } : { ...t, m: mapF(t.m, (f) => (f.includes("!") ? fix(f) : f)) })), nr: Object.fromEntries(Object.entries(b.nr).map(([k, v]) => [k, fix(`=${v}`).slice(1)])) };
}
// A tab's new name, in every formula that says the old one.
export function renameTab(b: Book, i: number, name: string): Book {
  const was = nameOf(b.tabs[i]!, i).toLowerCase();
  const fix = (f: string) => (f.includes("!") ? eachRef(f, (r) => refText(r.p && tabName(r.p).toLowerCase() === was ? { ...r, p: tabRef(name) } : r)) : f);
  return { tabs: b.tabs.map((t, j) => ({ ...t, ...(j === i ? { name } : {}), m: mapF(t.m, fix) })), nr: Object.fromEntries(Object.entries(b.nr).map(([k, v]) => [k, fix(`=${v}`).slice(1)])) };
}
// The older look written out, before row 1 can move: bold cells and a row that stays put.
export function modern(s: Sh): Sh {
  if (s.x?.z) return s;
  const c = { ...s.c };
  (s.m[0] ?? []).forEach((_, i) => (c[`0:${i}`] = { ...c[`0:${i}`], b: 1 }));
  return { ...s, c, x: { ...s.x, z: [1, 0] } };
}
// How far the words go: rows and columns up to the last filled cell. An unticked box isn't words.
export function filled(v: string[][]): [number, number] {
  let R = 0, C = 0;
  v.forEach((row, r) => { for (let c = row.length - 1; c >= 0; c--) if (row[c] && row[c] !== "FALSE") { R = r + 1; C = Math.max(C, c + 1); break; } });
  return [R, C];
}
export const areaText = (b: Area) => (b[0] === b[2] && b[1] === b[3] ? cellName(b[0], b[1]) : `${cellName(b[0], b[1])}:${cellName(b[2], b[3])}`);
// "B2:C9", "B:B", "3:4" or "'My Tab'!B2" as typed: the block, and its tab's name if it says one.
export function areaOf(t: string, rows: number, cols: number): { tab?: string; b: Area } | null {
  let out: { tab?: string; b: Area } | null = null, n = 0;
  const left = eachRef(`=${t.trim()}`, (r) => {
    n++;
    const z = r.z ?? r.a, rs = [r.a.r < 0 ? 0 : r.a.r, z.r < 0 ? rows - 1 : z.r], cs = [r.a.c < 0 ? 0 : r.a.c, z.c < 0 ? cols - 1 : z.c];
    const b: Area = [Math.min(...rs), Math.min(...cs), Math.max(...rs), Math.max(...cs)];
    if (b[2] < rows && b[3] < cols) out = { ...(r.p ? { tab: tabName(r.p) } : {}), b };
    return "";
  });
  return n === 1 && left === "=" ? out : null;
}
// Cells cut and pasted (or dragged) somewhere else. Formulas that read them read them in their new place.
export function moveBlock(b: Book, from: number, box: Area, to: number, r0: number, c0: number): Book {
  const A = nameOf(b.tabs[from]!, from), B = nameOf(b.tabs[to]!, to), dr = r0 - box[0], dc = c0 - box[1], far = from !== to;
  const inside = (r: number, c: number, q = box) => r >= q[0] && r <= q[2] && c >= q[1] && c <= q[3];
  const dest: Area = [r0, c0, box[2] + dr, box[3] + dc];
  const fix = (f: string, tab: number, went: boolean) => eachRef(f, (q) => {
    const here = q.p ? tabName(q.p).toLowerCase() === A.toLowerCase() : tab === from, z = q.z ?? q.a;
    if (here && q.a.r >= 0 && q.a.c >= 0 && z.r >= 0 && z.c >= 0 && inside(q.a.r, q.a.c) && inside(z.r, z.c)) {
      const go = (e: Ref["a"]) => ({ ...e, r: e.r + dr, c: e.c + dc });
      return refText({ p: far ? (went ? "" : tabRef(B)) : q.p, a: go(q.a), z: q.z && go(q.z) });
    }
    return refText(far && went && !q.p ? { ...q, p: tabRef(A) } : q);
  });
  const src = b.tabs[from]!, cells: { r: number; c: number; t: string; f?: CellFmt }[] = [];
  for (let r = box[0]; r <= box[2]; r++) for (let c = box[1]; c <= box[3]; c++) cells.push({ r, c, t: src.m[r]?.[c] ?? "", f: src.c[`${r}:${c}`] });
  const tabs = b.tabs.map((t, i) => ({ ...t, m: mapF(t.m, (f) => fix(f, i, false)) }));
  const wipe = (i: number, q: Area) => {
    const t = tabs[i]!;
    tabs[i] = { ...t, m: t.m.map((row, r) => (r >= q[0] && r <= q[2] ? row.map((x, c) => (c >= q[1] && c <= q[3] ? "" : x)) : row)), c: Object.fromEntries(Object.entries(t.c).filter(([k]) => { const [r, c] = k.split(":").map(Number) as [number, number]; return !inside(r, c, q); })) };
  };
  wipe(from, box);
  tabs[to] = grow(tabs[to]!, dest[2] + 1, dest[3] + 1);
  wipe(to, dest);
  const t = tabs[to]!, m = t.m.map((row) => [...row]), c = { ...t.c };
  // Dropdowns and rules are kept per tab, so a cell that goes to another tab leaves those behind.
  for (const x of cells) { m[x.r + dr]![x.c + dc] = isFormula(x.t) ? fix(x.t, from, true) : x.t; if (x.f) { const f = { ...x.f }; if (far) { delete f.dd; delete f.vr; } c[`${x.r + dr}:${x.c + dc}`] = f; } }
  tabs[to] = { ...t, m, c };
  const g = src.x?.g ?? [], went = g.filter((q) => inside(q[0], q[1]) && inside(q[2], q[3]));
  if (went.length) {
    const left = (q: Area[] | undefined) => (q ?? []).filter((x) => !went.includes(x));
    tabs[from] = { ...tabs[from]!, x: { ...tabs[from]!.x, g: left(tabs[from]!.x?.g) } };
    tabs[to] = { ...tabs[to]!, x: { ...tabs[to]!.x, g: [...left(tabs[to]!.x?.g), ...went.map((q): Area => [q[0] + dr, q[1] + dc, q[2] + dr, q[3] + dc])] } };
  }
  return { tabs, nr: Object.fromEntries(Object.entries(b.nr).map(([k, v]) => [k, fix(`=${v}`, -1, false).slice(1)])) };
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
    const x = new Date((days[0]! + d * i) * 86400000), y = x.getUTCFullYear(), mo = x.getUTCMonth(), dd = x.getUTCDate(), two = (v: number) => String(v).padStart(2, "0");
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
// Rows put in order by one column or several. Only the cells from c1 to c2 move; empty cells go last. v: the worked-out values.
export function sortRows(s: Sh, from: number, to: number, by: { c: number; down: boolean }[], c1 = 0, c2 = (s.m[0]?.length ?? 1) - 1, v = compute(s.m)): Sh {
  const key = (r: number, c: number): [number, number | string] => {
    const t = (v[r]?.[c] ?? "").trim();
    if (!t) return [9, ""];
    const n = parseNum(t) ?? momentOf(t)?.n ?? null;
    return n !== null ? [0, n] : [2, t];
  };
  const order = Array.from({ length: to - from + 1 }, (_, i) => from + i).map((r) => ({ r, k: by.map((x) => key(r, x.c)) }));
  order.sort((a, b) => {
    for (let i = 0; i < by.length; i++) {
      const p = a.k[i]!, q = b.k[i]!;
      if (p[0] === 9 || q[0] === 9) { if (p[0] !== q[0]) return p[0] - q[0]; continue; }
      const x = p[0] !== q[0] ? p[0] - q[0] : typeof p[1] === "number" ? p[1] - (q[1] as number) : String(p[1]).localeCompare(String(q[1]), "en", { numeric: true, sensitivity: "base" });
      if (x) return by[i]!.down ? -x : x;
    }
    return a.r - b.r;
  });
  const m = [...s.m], at = new Map<number, number>(), all = c1 === 0 && c2 >= (s.m[0]?.length ?? 1) - 1;
  order.forEach(({ r }, i) => {
    const to2 = from + i;
    at.set(r, to2);
    if (r !== to2) m[to2] = s.m[to2]!.map((was, c) => { if (c < c1 || c > c2) return was; const t = s.m[r]![c]!; return isFormula(t) ? moveRefs(t, to2 - r, 0) : t; });
  });
  const c = Object.fromEntries(Object.entries(s.c).map(([k, x]) => { const [r, q] = k.split(":").map(Number) as [number, number]; return [q >= c1 && q <= c2 ? `${at.get(r) ?? r}:${q}` : k, x]; }));
  return { ...s, m, c, ...(all ? { h: Object.fromEntries(Object.entries(s.h).map(([r, x]) => [at.get(+r) ?? r, x])) } : {}) };
}
// The block of filled cells around one, as Ctrl+A and a new filter take it.
export function regionOf(v: string[][], r: number, c: number): Area {
  const on = (y: number, x: number) => !!v[y]?.[x]?.trim();
  let [r1, c1, r2, c2] = [r, c, r, c];
  for (let go = true; go; ) {
    go = false;
    const row = (y: number) => { for (let x = Math.max(0, c1 - 1); x <= c2 + 1; x++) if (on(y, x)) return true; return false; }, col = (x: number) => { for (let y = Math.max(0, r1 - 1); y <= r2 + 1; y++) if (on(y, x)) return true; return false; };
    if (r1 > 0 && row(r1 - 1)) { r1--; go = true; }
    if (row(r2 + 1)) { r2++; go = true; }
    if (c1 > 0 && col(c1 - 1)) { c1--; go = true; }
    if (col(c2 + 1)) { c2++; go = true; }
  }
  return [r1, c1, r2, c2];
}

// ---------------------------------------------------------------------------
// The server's check
// ---------------------------------------------------------------------------

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const MAX_LISTS = 60;
export const MAX_CHOICES = 200;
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
const color = (v: unknown, names: Record<string, unknown>) => (typeof v === "string" && (Object.hasOwn(names, v) || HEX.test(v)) ? v : undefined);
const whole = (v: unknown, lo: number, hi: number): v is number => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;
const words = (v: unknown, n: number) => (typeof v === "string" ? v.slice(0, n) : "");
function cleanFmt(raw: unknown, lists: number, checks = 0): CellFmt | null {
  const o = obj(raw);
  const f: CellFmt = {};
  for (const k of ["b", "i", "u", "s", "w", "cb"] as const) if (o[k]) f[k] = 1;
  if (o.cl && !f.w) f.cl = 1;
  const tc = color(o.tc, TEXT_COLORS), bg = color(o.bg, FILL_COLORS), bc = color(o.bc, {});
  if (tc) f.tc = tc;
  if (bg) f.bg = bg;
  if (o.al === "l" || o.al === "c" || o.al === "r") f.al = o.al;
  if (o.va === "t" || o.va === "m" || o.va === "b") f.va = o.va;
  if (typeof o.nf === "string" && o.nf.length === 1 && "npudxacstzhk".includes(o.nf)) f.nf = o.nf as NumFmt;
  if (f.nf === "k") { f.np = words(o.np, 80); if (!f.np) { delete f.np; delete f.nf; } }
  if (whole(o.d, 0, 10)) f.d = o.d;
  if (!f.cb && whole(o.dd, 0, lists - 1)) f.dd = o.dd;
  if (whole(o.vr, 0, checks - 1)) f.vr = o.vr;
  if (typeof o.ff === "string" && Object.hasOwn(FONTS, o.ff)) f.ff = o.ff;
  if (whole(o.fs, 6, 72)) f.fs = o.fs;
  if (typeof o.bd === "string") { const bd = [..."trbl"].filter((x) => (o.bd as string).includes(x)).join(""); if (bd) { f.bd = bd; if (whole(o.bs, 2, 5)) f.bs = o.bs; if (bc) f.bc = bc; } }
  if (typeof o.ln === "string") { const ln = linkOf(o.ln); if (ln) f.ln = ln; }
  if (typeof o.nt === "string" && o.nt.trim()) f.nt = o.nt.slice(0, 2000);
  return Object.keys(f).length ? f : null;
}
function cleanSizes(raw: unknown, count: number, min: number, max: number) {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(obj(raw))) if (/^\d{1,4}$/.test(k) && +k < count && typeof v === "number" && Number.isFinite(v)) out[+k] = Math.round(Math.max(min, Math.min(max, v)));
  return out;
}
const list = (v: unknown, n: number): unknown[] => (Array.isArray(v) ? v.slice(0, n) : []);
function cleanExtras(q: Record<string, unknown>, R: number, C: number, max: SheetLimits, dds: number): Extras {
  const x: Extras = {};
  const area = (v: unknown): Area | null => { const b = list(v, 4); return b.length === 4 && whole(b[0], 0, max.rows) && whole(b[1], 0, max.cols - 1) && whole(b[2], b[0], max.rows) && whole(b[3], b[1], max.cols - 1) ? (b as Area) : null; };
  const lines = (v: unknown, n: number) => [...new Set(list(v, 3000).filter((i): i is number => whole(i, 0, n)))].sort((p, r) => p - r);
  const z = list(q.z, 2);
  if (whole(z[0], 0, 50) && whole(z[1], 0, 20)) x.z = z as [number, number];
  const g: Area[] = [];
  for (const v of list(q.g, 500)) { const b = area(v); if (b && b[2] < R && b[3] < C && (b[0] < b[2] || b[1] < b[3]) && !g.some((p) => p[0] <= b[2] && p[2] >= b[0] && p[1] <= b[3] && p[3] >= b[1])) g.push(b); }
  if (g.length) x.g = g;
  const hr = lines(q.hr, max.rows), hc = lines(q.hc, max.cols - 1);
  if (hr.length) x.hr = hr;
  if (hc.length) x.hc = hc;
  const fl = obj(q.fl);
  if (whole(fl.r, 0, max.rows) && whole(fl.c1, 0, max.cols - 1) && whole(fl.c2, fl.c1, max.cols - 1)) {
    const h: Record<string, ColFilter> = {};
    for (const [k, v] of Object.entries(obj(fl.h)).slice(0, 60)) {
      if (!/^\d{1,2}$/.test(k)) continue;
      const o = obj(v), off = list(o.v, 2000).filter((t): t is string => typeof t === "string").map((t) => t.slice(0, 500)), rule = list(o.k, 3);
      if (off.length) h[+k] = { v: off };
      if (typeof rule[0] === "string" && Object.hasOwn(RULES, rule[0])) h[+k] = { ...h[+k], k: [rule[0], words(rule[1], 200), words(rule[2], 200)] };
    }
    x.fl = { r: fl.r, c1: fl.c1, c2: fl.c2, ...(some(h) ? { h } : {}) };
  }
  const cf = list(q.cf, 60).flatMap((v): Rule[] => {
    const o = obj(v), b = area(o.b), cs = list(o.cs, 3).map((t) => (typeof t === "string" && HEX.test(t) ? t : ""));
    if (!b || typeof o.op !== "string") return [];
    if (o.op === "scale") return cs.length >= 2 && cs.every(Boolean) ? [{ b, op: o.op, cs }] : [];
    if (o.op === "band") return cs.length === 3 ? [{ b, op: o.op, cs }] : [];
    if (o.op === "fx" ? !isFormula(words(o.a, MAX_FORMULA)) : !Object.hasOwn(RULES, o.op)) return [];
    return [{ b, op: o.op, ...(o.a ? { a: words(o.a, MAX_FORMULA) } : {}), ...(o.z ? { z: words(o.z, 200) } : {}), f: cleanFmt(o.f, dds) ?? {} }];
  });
  if (cf.length) x.cf = cf;
  const vr = list(q.vr, 60).map((v): Check => { const o = obj(v), op = typeof o.op === "string" && Object.hasOwn(CHECKS, o.op) ? o.op : "full"; return { op, ...(o.a ? { a: words(o.a, 200) } : {}), ...(o.z ? { z: words(o.z, 200) } : {}), ...(o.no ? { no: 1 as const } : {}), ...(o.tip ? { tip: words(o.tip, 200) } : {}) }; });
  if (vr.length) x.vr = vr;
  const oc = list(q.oc, MAX_LISTS).map((v) => list(v, MAX_CHOICES).map((t) => (typeof t === "string" && HEX.test(t) ? t : "")));
  if (oc.some((v) => v.some(Boolean))) x.oc = oc;
  const ch = list(q.ch, 20).flatMap((v): Chart[] => {
    const o = obj(v), b = area(o.b), n = (t: unknown, lo: number, hi: number, or: number) => (typeof t === "number" && Number.isFinite(t) ? Math.round(Math.max(lo, Math.min(hi, t))) : or);
    return b && ["col", "bar", "line", "area", "pie", "dots"].includes(o.k as string) ? [{ k: o.k as ChartKind, b, ...(o.t ? { t: words(o.t, 120) } : {}), x: n(o.x, 0, 20000, 0), y: n(o.y, 0, 60000, 0), w: n(o.w, 220, 1600, 480), h: n(o.h, 160, 1200, 300), ...(o.st ? { st: 1 as const } : {}) }] : [];
  });
  if (ch.length) x.ch = ch;
  if (q.gl === 0) x.gl = 0;
  if (typeof q.tab === "string" && HEX.test(q.tab)) x.tab = q.tab;
  return x;
}
const FORMULA_CHARS = /^=[A-Z0-9+\-*/().,;:%$#!?_ \t\n&^<>="'[\]{}|@~]*$/i;
export const formulaSafe = (f: string) => f.startsWith("'=") || (f.length <= MAX_FORMULA && (isFormula(f) && FORMULA_CHARS.test(f.replace(/"(?:[^"]|"")*"/g, '""').replace(/'(?:[^']|'')*'!/g, "X!"))));
const NAME = /^[A-Z_][A-Z0-9_]{0,60}$/i;
export const nameOk = (t: string) => NAME.test(t) && !/^[A-Z]{1,2}\d+$/i.test(t) && !/^(TRUE|FALSE|R|C)$/i.test(t);
// Only known cell looks, sizes and formulas stay. Text that doesn't fit the limits is clipped.
export function cleanSheet(raw: unknown, max: SheetLimits, first = true): SheetData {
  const o = obj(raw);
  const txt = (x: unknown, n: number) => String(x ?? "").slice(0, n);
  const cols = (Array.isArray(o.cols) ? o.cols : []).slice(0, max.cols).map((c) => txt(c, max.head));
  const rows = (Array.isArray(o.rows) ? o.rows : []).slice(0, max.rows).map((r) => cols.map((_, i) => txt(Array.isArray(r) ? r[i] : "", max.cell)));
  const name = words(o.name, 60).trim(), used = new Set([name.toLowerCase()]);
  const others = first ? list(o.more, MAX_TABS - 1).map((t, i) => { const g = cleanSheet(t, max, false); let n = g.name ?? `Sheet${i + 2}`; for (let k = 2; used.has(n.toLowerCase()); k++) n = `${(g.name ?? "Sheet").slice(0, 55)} ${k}`; used.add(n.toLowerCase()); return { ...g, name: n }; }) : [];
  const nr = first ? Object.fromEntries(Object.entries(obj(o.nr)).slice(0, 100).filter((e): e is [string, string] => nameOk(e[0]) && typeof e[1] === "string" && (rangeOk(e[1]) || (e[1].includes("#REF!") && formulaSafe(`=${e[1]}`))))) : {};
  const out: SheetData = { cols, rows, ...(name ? { name } : {}), ...(others.length ? { more: others } : {}), ...(some(nr) ? { nr } : {}) };
  if (!o.fmt) return out;
  const q = obj(o.fmt);
  const keyOk = (k: string) => { const p = /^(0|[1-9]\d{0,3}):(0|[1-9]\d?)$/.exec(k); return !!p && +p[1]! <= rows.length && +p[2]! < cols.length; };
  const lists = (Array.isArray(q.o) ? q.o : []).slice(0, MAX_LISTS).map(cleanChoices);
  const x = cleanExtras(q, rows.length + 1, cols.length, max, lists.length);
  const c: Record<string, CellFmt> = {};
  for (const [k, v] of Object.entries(obj(q.c))) { const f = keyOk(k) ? cleanFmt(v, lists.length, x.vr?.length ?? 0) : null; if (f) c[k] = f; }
  if (x.vr && !Object.values(c).some((f) => f.vr !== undefined)) delete x.vr;
  const f: Record<string, [string, string]> = {};
  let count = 0;
  for (const [k, v] of Object.entries(obj(q.f))) {
    if (!keyOk(k) || !Array.isArray(v) || typeof v[0] !== "string" || typeof v[1] !== "string" || count >= MAX_FORMULAS) continue;
    if (!formulaSafe(v[0])) {
      // Starts with = but can't be a formula ("=> Dr. Lee’s lab"): what was typed is kept, as words.
      const [r, i] = k.split(":").map(Number) as [number, number], row = r ? rows[r - 1]! : cols, t = v[0].slice(0, max.cell);
      if (row[i] !== v[1].slice(0, max.cell)) continue;
      row[i] = t;
      f[k] = [`'${t}`, t];
      count++;
      continue;
    }
    f[k] = [v[0], v[1].slice(0, max.cell)];
    count++;
  }
  const fills: Spill = {};
  for (const [k, v] of Object.entries(obj(q.x))) if (f[k] && Array.isArray(v) && whole(v[0], 1, max.rows + 1) && whole(v[1], 1, COLS)) fills[k] = [v[0], v[1]];
  const w = cleanSizes(q.w, max.cols, 20, 1000);
  const h = cleanSizes(q.h, max.rows + 1, 18, 600);
  const has = some;
  const fmt: SheetFmt = { ...x, ...(has(c) ? { c } : {}), ...(has(f) ? { f } : {}), ...(has(w) ? { w } : {}), ...(has(h) ? { h } : {}), ...(Object.values(c).some((y) => y.dd !== undefined) ? { o: lists } : {}), ...(has(fills) ? { x: fills } : {}) };
  return has(fmt) ? { ...out, fmt: { ...fmt, n: Number.isInteger(q.n) ? (q.n as number) : rows.length } } : out;
}
// A save: checked, and every formula worked out again here. prev: the saved copy. A screen that doesn't know about cell
// looks (the phone app's plan) may take out one row or column; the looks move along with the rest. One that doesn't know
// tabs, merges or rules sends none: they stay as they were.
export function saveSheet(raw: unknown, max: SheetLimits, prev?: SheetData): SheetData {
  let g = cleanSheet(raw, max);
  const older = obj(obj(raw).fmt).e === undefined;
  if (older && prev?.fmt) {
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
    } else {
      const kept = Object.fromEntries([...EXTRAS, "x" as const].filter((k) => prev.fmt![k] !== undefined && g.fmt?.[k] === undefined).map((k) => [k, prev.fmt![k]]));
      if (some(kept)) g = cleanSheet({ ...g, fmt: { ...g.fmt, ...kept } }, max);
    }
  }
  if (older && prev && obj(raw).more === undefined && (prev.more || prev.nr)) g = { ...g, ...(prev.name ? { name: prev.name } : {}), ...(prev.more ? { more: prev.more } : {}), ...(prev.nr ? { nr: prev.nr } : {}) };
  if (!g.fmt && !g.more) return g;
  return cleanSheet(fromBook(toBook(g)), max);
}
// Why a sheet can't be saved, before anything of it is dropped without saying so. Null: it can.
const MAX_SAVED = 4_000_000; // characters. The website can't receive much more in one go
export function sheetProblem(raw: unknown): string | null {
  const o = obj(raw), tabs = [o, ...list(o.more, 1000)].map(obj);
  if (tabs.length > MAX_TABS) return `A sheet can have up to ${MAX_TABS} tabs.`;
  if (tabs.some((t) => Object.keys(obj(obj(t.fmt).f)).length > MAX_FORMULAS)) return `Not saved: a tab can have up to ${MAX_FORMULAS.toLocaleString("en-US")} formulas. Take some out, or turn them into plain values.`;
  return JSON.stringify(raw ?? null).length > MAX_SAVED ? "Not saved: this sheet is too big. Move some of it to a new sheet." : null;
}
// The sheet's first tab as it reads: every value in its number format, with the column names first.
export function shownRows(g: SheetData): string[][] {
  const all = [g.cols, ...g.rows], n = Math.max(1, filled(all)[0]);
  return all.slice(0, n).map((row, r) => row.map((t, c) => { const f = g.fmt?.c?.[`${r}:${c}`]; return f?.cb && r ? (t === "TRUE" ? "Yes" : t && t !== "FALSE" ? t : row.some((x) => x && x !== "FALSE" && x !== t) ? "No" : "") : show(t, f); }));
}
// Each tab as a table for Word and PDF: what's hidden left out, merged cells as one, with every look.
export type Seen = { t: string; f: CellFmt; link: string | null; span: number; down: number } | null; // null: under a merged cell
export function printed(g: SheetData): { name: string; widths: number[]; rows: Seen[][]; head: boolean }[] {
  const b = toBook(g), w = computeBook(b), tabs = tabsOf(g);
  return b.tabs.flatMap((s, i) => {
    const text = shownRows(tabs[i]!.grid), off = rowsOff(s, w[i]!.v), hide = new Set(s.x?.hc), looks = ruleLooks(i, b, w), last = filled(text)[1];
    // A new blank sheet has no headings: nothing after the last filled column is drawn. Older ones keep all they had.
    const cols = Array.from({ length: s.x?.z ? last : text[0]?.length ?? 0 }, (_, c) => c).filter((c) => !hide.has(c)), rows = text.map((_, r) => r).filter((r) => !off.has(r));
    if (!cols.length || (b.tabs.length > 1 && !last)) return [];
    return [{
      name: tabs[i]!.name, head: boldTop(s.x), widths: cols.map((c) => s.w[c] ?? 120),
      rows: rows.map((r) => cols.map((c): Seen => {
        const m = s.x?.g?.find((q) => r >= q[0] && r <= q[2] && c >= q[1] && c <= q[3]), across = m ? cols.filter((x) => x >= m[1] && x <= m[3]) : [c], down = m ? rows.filter((x) => x >= m[0] && x <= m[2]) : [r];
        if (across[0] !== c || down[0] !== r) return null;
        const k = m ? `${m[0]}:${m[1]}` : `${r}:${c}`, f = { ...(boldTop(s.x) && r === 0 ? { b: 1 as const } : {}), ...s.c[k], ...looks[k] };
        return { t: text[m ? m[0] : r]?.[m ? m[1] : c] ?? "", f, link: f.ln ?? null, span: across.length, down: down.length };
      })),
    }];
  });
}
// Every tab as it reads, one after another, with their names when there's more than one.
export const shownAll = (g: SheetData): string[][] => { const t = tabsOf(g); return t.length === 1 ? shownRows(g) : t.flatMap((x, i) => [...(i ? [[""]] : []), [x.name], ...shownRows(x.grid)]); };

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

export const sheetSize = (g: SheetData): { cells: number; chars: number } => {
  let cells = 0, chars = 0;
  for (const { grid } of tabsOf(g)) for (const r of [grid.cols, ...grid.rows]) for (const t of r) if (t.trim()) { cells++; chars += t.length; }
  return { cells, chars };
};
// The same sheet? (The database doesn't keep the order of fmt's keys.)
const ordered = (x: unknown): unknown =>
  Array.isArray(x) ? x.map(ordered) : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).filter(([, y]) => y !== undefined).sort(([p], [q]) => (p < q ? -1 : 1)).map(([k, y]) => [k, ordered(y)])) : x;
export const sameSheet = (a: SheetData, b: SheetData) => { const j = (g: SheetData) => JSON.stringify(ordered({ ...g, more: g.more?.length ? g.more : undefined })); return j(a) === j(b); };
// More than half went at once (deleted by mistake, say): the fuller sheet stays as its own save.
export const sheetCutShort = (was: SheetData, now: SheetData) => {
  const a = sheetSize(was), b = sheetSize(now), rows = (g: SheetData) => sheetSize({ cols: [], rows: g.rows, more: g.more }).cells;
  const n = rows(was);
  return (a.cells >= 4 && b.cells < a.cells / 2) || (n >= 4 && rows(now) < n / 2) || (a.chars > 200 && b.chars < a.chars / 2);
};
// Cells that differ, formulas and all, by place. looks: only colors, formats or sizes changed.
export function sheetChanges(was: SheetData, now: SheetData): { cells: { at: string; was: string; now: string }[]; looks: boolean } {
  const P = toBook(was).tabs, Q = toBook(now).tabs;
  const cells: { at: string; was: string; now: string }[] = [];
  for (let t = 0; t < Math.max(P.length, Q.length); t++) {
    const A = P[t]?.m ?? [], B = Q[t]?.m ?? [], where = Math.max(P.length, Q.length) > 1 ? `${nameOf(Q[t] ?? P[t] ?? {}, t)}: ` : "";
    for (let r = 0; r < Math.max(A.length, B.length); r++)
      for (let c = 0; c < Math.max(A[r]?.length ?? 0, B[r]?.length ?? 0); c++) {
        const x = A[r]?.[c] ?? "", y = B[r]?.[c] ?? "";
        if (x !== y) cells.push({ at: where + cellName(r, c), was: x, now: y });
      }
  }
  return { cells, looks: !cells.length && !sameSheet(was, now) };
}
