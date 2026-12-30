"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  alignOf, areaOf, areaText, cellName, checkOk, colName, computeBook, decimalsOf, deleteCols, deleteRows, eachRef, filled, fillOf, fillValue, FONTS, fnHelp, follow, freezeOf, fromBook, FUNCS, grow, inkOf, insertCols, insertRows, isFormula, listFor, MAX_TABS, modern, moveBlock, moveCols, moveRefs, moveRows,
  nameOf, nameOk, NB_SHEET_MAX, parseNum, regionOf, renameTab, rowsOff, ruleLooks, show, sortRows, tabName, tabRef, tidyFormula, toBook, toTsv, upper, type Area, type Book, type CellFmt, type Change, type Chart, type ColFilter, type Extras, type Sh, type SheetData, type SheetLimits, type Worked,
} from "@/lib/notebook/sheet";
import { useCanPrint } from "../canPrint";
import { Chevron } from "../icons";
import { toast } from "../toast";
import ChartView from "./SheetChart";
import { fromClipboard, type Cell } from "./sheetClip";
import { Btn, Filter, I, key, Menu, Pop, PopCtx, Swatches, useMac, type Item } from "./SheetParts";
import Row, { cellStyle, linkIn, setFace, SIZE, textWidth, type Cover } from "./SheetRow";
import type { Ctl, Dlg } from "./SheetDialogs";
import "./sheet.css";

// A sheet that works like Google Sheets (the same as AdmitMD's, rebuilt Dec 29): the Notebook's sheets. It only shows and changes the grid it's given; whoever holds it saves (onChange gets the whole new grid).
// edit=false: look, select and copy only (parents, admins, earlier versions).
export { Btn, I, Pop, PopCtx } from "./SheetParts";
const Dialogs = dynamic(() => import("./SheetDialogs"), { ssr: false });

const W = 120; // a column's width, unless it was changed
const RN = 46, HH = 25; // the row numbers' width and the letters' height
const NONE: Record<string, CellFmt> = {};
type At = { r: number; c: number };
type Box = { r1: number; r2: number; c1: number; c2: number };
type Sel = { cur: At; end: At; more: Box[] }; // more: blocks picked before with Ctrl held down
type Snap = { b: Book; t: number; sel: Sel };
// mode: typing started by typing (arrows leave), editing by Enter, F2 or a double click, or in the bar (arrows move the caret).
// point: the cell name the arrows or the mouse are putting in a formula. pre: how much was typed, before the suggested rest.
type Edit = { text: string; mode: "type" | "edit" | "bar"; before: Snap; tab: number; at: At; point: { start: number; end: number; from: At; to: At } | null; pre?: number };
type PasteMode = "all" | "values" | "look" | "flip";
// What was last copied here: pasting it back brings looks and formulas too.
let clip: { text: string; rows: Cell[][]; g: Area[]; lists: string[][]; colors: string[][]; cut: { owner: object; tab: number; box: Area } | null } | null = null;

const boxOf = (a: At, b: At): Box => ({ r1: Math.min(a.r, b.r), r2: Math.max(a.r, b.r), c1: Math.min(a.c, b.c), c2: Math.max(a.c, b.c) });
const area = (x: Box): Area => [x.r1, x.c1, x.r2, x.c2];
const HOME: Sel = { cur: { r: 0, c: 0 }, end: { r: 0, c: 0 }, more: [] };
const YES = /^(true|yes|y|x|1|✓|done)$/i;
const NO = /^(false|no|n|0|)$/i;
const REFS = ["#e8710a", "#7b1fa2", "#1a73e8", "#188038", "#c5221f", "#b31b74"];
// Offered before the others that start the same way.
const OFTEN = ["SUM", "SUMIF", "SUMIFS", "AVERAGE", "AVERAGEIF", "COUNT", "COUNTA", "COUNTIF", "COUNTIFS", "MAX", "MIN", "MEDIAN", "IF", "IFS", "IFERROR", "AND", "OR", "NOT", "VLOOKUP", "XLOOKUP", "INDEX", "MATCH", "ROUND", "TODAY", "DATE", "DAYS", "TEXT", "LEFT", "RIGHT", "LEN", "TRIM", "UPPER", "LOWER", "PROPER", "CONCATENATE", "FILTER", "SORT", "UNIQUE", "PIVOT"].filter((n) => FUNCS.includes(n));
const FORMATS: [string, CellFmt["nf"] | "", string][] = [["Automatic", "", "1000.12"], ["Plain Text", "x", ""], ["Number", "n", "1,000.12"], ["Percent", "p", "10%"], ["Scientific", "s", "1.00E+03"], ["Accounting", "a", "$ (1,000.12)"], ["Currency", "u", "$1,000.12"], ["Currency Rounded", "c", "$1,000"], ["Date", "d", "Sep 26, 2026"], ["Time", "t", "3:59 PM"], ["Date Time", "z", "Sep 26, 2026 3:59 PM"], ["Duration", "h", "24:01:00"]];

export default function SheetGrid({ grid, edit, label, onChange, onTabShown, max = NB_SHEET_MAX }: { grid: SheetData; edit: boolean; label: string; onTabShown?: (i: number) => void; onChange: (g: SheetData) => void; max?: SheetLimits }) {
  // The working copy: every tab, and its values. cache: the one just sent out, so it isn't rebuilt from what comes back.
  type Live = { g: SheetData; b: Book; w: Worked[] };
  const cache = useRef<Live | null>(null);
  const live = useMemo((): Live => { if (cache.current?.g === grid) return cache.current; const b = toBook(grid); return { g: grid, b, w: computeBook(b) }; }, [grid]);
  const now = useRef(live);
  now.current = live;
  const cost = useRef(0); // how long the last change took to work out
  const undo = useRef<Snap[]>([]);
  const redo = useRef<Snap[]>([]);
  const [, tick] = useState(0);
  const [tabAt, setTabAt] = useState(0);
  const book = live.b, t = Math.min(tabAt, book.tabs.length - 1), s = book.tabs[t]!, vals = live.w[t]!.v;
  const sels = useRef<Record<number, Sel>>({});
  const [sel0, setSel] = useState<Sel>(HOME);
  const [on, setOn] = useState(false); // has been clicked into
  const [ed, setEdState] = useState<Edit | null>(null);
  const edRef = useRef<Edit | null>(null);
  const setEd = (e: Edit | null) => { edRef.current = e; setEdState(e); };
  const [caret, setCaret] = useState(0);
  const [pickAt, setPickAt] = useState(0); // in the list of functions
  const [size, setSize] = useState<{ axis: "w" | "h"; i: number; px: number } | null>(null);
  const [pop, setPop] = useState<{ kind: string; x: number; y: number; col?: number; tab?: number } | null>(null);
  const [dlg, setDlg] = useState<Dlg | null>(null);
  const [find, setFind] = useState<{ q: string; to: string; exact: boolean; whole: boolean; all: boolean; replace: boolean } | null>(null);
  const [drop, setDrop] = useState<{ axis: "r" | "c"; at: number } | null>(null); // where dragged rows or columns will land
  const [ring, setRing] = useState<Box | null>(null); // filling or moving cells: where they'll go
  const [paint, setPaint] = useState<Cell[][] | null>(null);
  const [cutAt, setCutAt] = useState<{ tab: number; box: Box } | null>(null);
  const [full, setFull] = useState(false);
  const [formulas, setFormulas] = useState(false);
  const [chartOn, setChartOn] = useState(-1);
  const [naming, setNaming] = useState<number | null>(null);
  const [vp, setVp] = useState({ top: 0, h: 900, w: 900 });
  const [ready, setReady] = useState(false);
  const [RH, setRH] = useState(25);
  const isMac = useMac();
  const wrap = useRef<HTMLDivElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const ta = useRef<HTMLTextAreaElement>(null);
  const bar = useRef<HTMLInputElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const me = useRef({}); // this sheet, for what was cut from it
  const touch = useRef(false);
  const leave = useRef(false); // Esc, then Tab, goes on past the sheet
  const reopen = useRef(false); // closing and opening the phone's keyboard isn't leaving the cell
  const tabFrom = useRef<number | null>(null); // the column Tab started from: Enter goes back under it
  const valuesOnly = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const caretTo = useRef<number | null>(null);
  const meas = useRef(new Map<string, number>()); // rows that grew to fit their words
  const [measured, setMeasured] = useState(0);

  useEffect(() => { onTabShown?.(t); }, [t]); // eslint-disable-line react-hooks/exhaustive-deps
  // A newer copy came from outside (another window): nothing here can be undone into it.
  useEffect(() => {
    if (cache.current && cache.current.g !== grid) { 
      undo.current = []; redo.current = []; clearTimeout(timer.current);
      // A cell being typed in stays open, on top of the new copy.
      const e = edRef.current, b = now.current.b;
      setEd(e && b.tabs[e.tab]?.m[e.at.r]?.[e.at.c] !== undefined ? { ...e, before: { ...e.before, b } } : null);
      tick((n) => n + 1);
    }
    cache.current = now.current;
  }, [grid]);
  useEffect(() => {
    const box = scroll.current;
    if (!box) return;
    setFace(getComputedStyle(box).fontFamily);
    setRH(matchMedia("(pointer: coarse)").matches ? 36 : 25);
    setReady(true);
    const see = new ResizeObserver(() => setVp((v) => (v.h === box.clientHeight && v.w === box.clientWidth ? v : { ...v, h: box.clientHeight, w: box.clientWidth })));
    see.observe(box);
    return () => see.disconnect();
  }, []);

  // ---- where everything is ----------------------------------------------------
  const R = s.m.length, C = s.m[0]?.length ?? 0, x = s.x;
  const nR = edit ? Math.min(max.rows + 1, Math.max(R + 20, 1000)) : R;
  const nC = edit ? Math.min(max.cols, Math.max(C + 1, 26)) : C;
  const [dR, dC] = useMemo(() => filled(vals), [vals]);
  const off = useMemo(() => rowsOff(s, vals), [s, vals]);
  const visible = useMemo(() => { const out: number[] = []; for (let r = 0; r < nR; r++) if (!off.has(r)) out.push(r); return out; }, [off, nR]);
  const cols = useMemo(() => { const h = new Set(x?.hc); return Array.from({ length: nC }, (_, c) => c).filter((c) => !h.has(c)); }, [x?.hc, nC]);
  const widths = useMemo(() => Array.from({ length: nC }, (_, c) => (size?.axis === "w" && size.i === c ? size.px : s.w[c] ?? W)), [nC, s.w, size]);
  const lefts = useMemo(() => { const out = [0], h = new Set(x?.hc); for (let c = 0; c < nC; c++) out.push(out[c]! + (h.has(c) ? 0 : widths[c]!)); return out; }, [widths, nC, x?.hc]);
  const stickL = useMemo(() => lefts.map((l) => l + RN), [lefts]);
  const tops = useMemo(() => {
    const out = [0];
    for (let r = 0; r < nR; r++) out.push(out[r]! + (off.has(r) ? 0 : size?.axis === "h" && size.i === r ? size.px : s.h[r] ?? meas.current.get(`${t}:${r}`) ?? RH));
    return out;
  }, [nR, off, s.h, size, RH, t, measured]); // eslint-disable-line react-hooks/exhaustive-deps
  // What stays put, unless there'd be no room left to scroll the rest.
  const [zr, zc] = freezeOf(x), fr = tops[Math.min(zr, nR)]! < vp.h * 0.75 ? Math.min(zr, nR) : 0, fc = lefts[Math.min(zc, nC)]! < (vp.w - RN) * 0.75 ? Math.min(zc, nC) : 0;
  const nextIn = (list: number[], i: number, d: number) => { const k = list.indexOf(i); if (k >= 0) return list[Math.max(0, Math.min(list.length - 1, k + d))]!; const near = d > 0 ? list.find((q) => q > i) : [...list].reverse().find((q) => q < i); return near ?? list[d > 0 ? list.length - 1 : 0] ?? 0; };

  const cover = useMemo(() => {
    if (!x?.g?.length) return null;
    const out = new Map<string, Cover>();
    for (const [r1, c1, r2, c2] of x.g) {
      const rs = visible.filter((r) => r >= r1 && r <= r2), cs = cols.filter((c) => c >= c1 && c <= c2);
      if (!rs.length || !cs.length) continue;
      const one: Cover = { r: r1, c: c1, vr: rs[0]!, vc: cs[0]!, rs: rs.length, cs: cs.length, w: cs.reduce((a, c) => a + widths[c]!, 0) };
      for (const r of rs) for (const c of cs) out.set(`${r}:${c}`, one);
    }
    return out;
  }, [x?.g, visible, cols, widths]);
  const mergeAt = (r: number, c: number) => x?.g?.find((g) => r >= g[0] && r <= g[2] && c >= g[1] && c <= g[3]);
  const anchor = (a: At): At => { const g = mergeAt(a.r, a.c); return g ? { r: g[0], c: g[1] } : a; };
  // Picking part of a merged cell picks all of it.
  const whole = (b: Box): Box => {
    let out = b;
    for (let go = !!x?.g?.length; go; ) { go = false; for (const g of x!.g!) if (g[0] <= out.r2 && g[2] >= out.r1 && g[1] <= out.c2 && g[3] >= out.c1 && (g[0] < out.r1 || g[2] > out.r2 || g[1] < out.c1 || g[3] > out.c2)) { out = { r1: Math.min(out.r1, g[0]), r2: Math.max(out.r2, g[2]), c1: Math.min(out.c1, g[1]), c2: Math.max(out.c2, g[3]) }; go = true; } }
    return out;
  };
  // Never past the sheet (a paste that was cut short, a tab that got smaller).
  const inside = (a: At): At => ({ r: Math.max(0, Math.min(a.r, nR - 1)), c: Math.max(0, Math.min(a.c, nC - 1)) });
  const cur = inside(sel0.cur), end = inside(sel0.end), more = sel0.more;
  const b = whole(boxOf(cur, end)), blocks = [...more, b];
  const wide = (q: Box) => q.c1 === 0 && q.c2 === nC - 1, high = (q: Box) => q.r1 === 0 && q.r2 === nR - 1;
  const allCols = wide(b), allRows = high(b); // whole rows, whole columns
  const single = b.r1 === b.r2 && b.c1 === b.c2 || (!!mergeAt(cur.r, cur.c) && String(area(b)) === String(mergeAt(cur.r, cur.c)));
  const inBox = (q: Box = b) => visible.filter((r) => r >= q.r1 && r <= q.r2);
  const names = book.tabs.map(nameOf);

  // The rows in sight, and a few more above and below.
  const rows = useMemo(() => {
    const from = vp.top - 500, to = vp.top + vp.h + 500;
    const body = visible.filter((r) => r >= fr);
    let a = body.findIndex((r) => tops[r + 1]! > from + (tops[fr] ?? 0)), z = body.length - 1;
    if (a < 0) a = Math.max(0, body.length - 40);
    while (z > a && tops[body[z]!]! > to) z--;
    for (const g of x?.g ?? []) { const i = body.findIndex((r) => r >= g[0]), j = body.findLastIndex((r) => r <= g[2]); if (i >= 0 && j >= i && i <= z && j >= a) { a = Math.min(a, i); z = Math.max(z, j); } }
    const list = body.slice(a, z + 1);
    return { top: visible.filter((r) => r < fr), list, before: list.length ? tops[list[0]!]! - tops[fr]! : 0, after: list.length ? tops[nR]! - tops[list[list.length - 1]! + 1]! : 0 };
  }, [visible, tops, vp, fr, nR, x?.g]);
  // Rows without a height of their own are as tall as their words.
  useLayoutEffect(() => {
    let changed = false;
    for (const tr of scroll.current?.querySelectorAll<HTMLTableRowElement>("tr[data-tr]") ?? []) {
      const r = +tr.dataset.tr!, k = `${t}:${r}`;
      if (s.h[r] !== undefined || (size?.axis === "h" && size.i === r)) continue;
      const high = Math.max(RH, ...[...tr.cells].map((td) => { const el = td.rowSpan === 1 ? td.querySelector<HTMLElement>(":scope > .sh-in") : null; return el ? el.offsetHeight + 7 : 0; })), was = meas.current.get(k) ?? RH;
      if (Math.abs(high - was) > 0.5) { if (high === RH) meas.current.delete(k); else meas.current.set(k, high); changed = true; }
    }
    if (changed) setMeasured((n) => n + 1);
  });

  // ---- changing -------------------------------------------------------------
  const snap = (): Snap => ({ b: now.current.b, t, sel: { cur, end, more } });
  const emitBook = (next: Book, from: Snap | null = snap()) => {
    if (from) { undo.current = [...undo.current.slice(-99), from]; redo.current = []; }
    const at = performance.now(), w = computeBook(next), g = fromBook(next, w);
    cost.current = performance.now() - at;
    cache.current = now.current = { g, b: next, w };
    onChange(g);
    tick((n) => n + 1);
  };
  const S = () => now.current.b.tabs[t]!;
  const emit = (next: Sh, from?: Snap | null, i = t) => emitBook({ ...now.current.b, tabs: now.current.b.tabs.map((q, j) => (j === i ? next : q)) }, from);
  // Rows or columns were added, removed or moved: the other tabs' formulas follow.
  const emitLines = (next: Sh, ch: Change[]) => emitBook(follow(now.current.b, t, next, ch));
  const setX = (patch: Partial<Extras>, base = S()) => { const y = { ...base.x, ...patch }; for (const k of Object.keys(y) as (keyof Extras)[]) if (y[k] === undefined) delete y[k]; emit({ ...base, x: Object.keys(y).length ? y : undefined }); };
  const step = (from: React.RefObject<Snap[]>, to: React.RefObject<Snap[]>) => {
    commit();
    const last = from.current[from.current.length - 1];
    if (!last) return;
    from.current = from.current.slice(0, -1);
    to.current = [...to.current, { ...snap(), t: last.t, sel: last.sel }];
    emitBook(last.b, null);
    setTabAt(last.t);
    setSel(last.sel);
    setCutAt(null);
  };
  const doUndo = () => step(undo, redo);
  const doRedo = () => step(redo, undo);
  const put = (from: Sh, cells: { r: number; c: number; t?: string; f?: CellFmt | null }[]): Sh => {
    const g = grow(from, cells.reduce((a, q) => Math.max(a, q.r), 0) + 1, cells.reduce((a, q) => Math.max(a, q.c), 0) + 1);
    const m = [...g.m], c = { ...g.c }, own = new Set<number>();
    for (const q of cells) {
      if (q.t !== undefined) {
        if (!own.has(q.r)) { m[q.r] = [...m[q.r]!]; own.add(q.r); }
        m[q.r]![q.c] = q.t.slice(0, q.r === 0 ? max.head : max.cell);
      }
      if (q.f === null) delete c[`${q.r}:${q.c}`];
      else if (q.f) c[`${q.r}:${q.c}`] = q.f;
    }
    return { ...g, m: own.size ? m : g.m, c: cells.some((q) => q.f !== undefined) ? c : g.c };
  };
  // Whole rows and columns stop at what's filled in, so clearing column B doesn't add empty rows.
  const trim = (q: Box): Box => ({ ...q, r2: high(q) ? Math.max(0, R - 1) : q.r2, c2: wide(q) ? Math.max(0, C - 1) : q.c2 });
  // Looks go on a little past the last filled row, so the next ones typed there look the same.
  const ahead = (q: Box): Box => ({ ...q, r2: high(q) ? Math.min(nR - 1, Math.max(R - 1, 99)) : q.r2, c2: wide(q) ? Math.max(C - 1, Math.min(nC, 26) - 1) : q.c2 });
  const lister = (list: Box[]) => { const seen = new Set<string>(); return list.flatMap((q) => inBox(q).flatMap((r) => cols.filter((c) => c >= q.c1 && c <= q.c2).map((c) => ({ r, c })))).filter(({ r, c }) => { const k = `${r}:${c}`, g = cover?.get(k); if (seen.has(k) || (g && (g.r !== r || g.c !== c))) return false; seen.add(k); return true; }); };
  const cellsIn = () => lister(blocks.map(trim));
  const fmtAt = (r: number, c: number): CellFmt => S().c[`${r}:${c}`] ?? {};
  const lean = (f: CellFmt): CellFmt | null => { const o = Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined)) as CellFmt; return Object.keys(o).length ? o : null; };
  const setFmt = (change: (f: CellFmt, at: At) => CellFmt) => {
    commit();
    const list = lister(blocks.map(ahead));
    if (list.length) emit(put(S(), list.map((q) => ({ ...q, f: lean(change({ ...fmtAt(q.r, q.c) }, q)) }))));
    focus();
  };
  const toggle = (k: "b" | "i" | "u" | "s") => { const old = k === "b" && !S().x?.z; const all = cellsIn().every(({ r, c }) => fmtAt(r, c)[k] || (old && r === 0)); if (all && old && b.r1 === 0) { commit(); emit(modern(S())); undo.current.pop(); } setFmt((f) => ({ ...f, [k]: all ? undefined : 1 })); };
  const plain = () => setFmt((f) => ({ cb: f.cb, dd: f.dd, vr: f.vr, nt: f.nt, ln: f.ln })); // boxes, dropdowns, rules, notes and links aren't looks
  const clear = () => { commit(); const list = cellsIn().filter(({ r, c }) => S().m[r]?.[c]); if (list.length) emit(put(S(), list.map((q) => ({ ...q, t: fmtAt(q.r, q.c).cb ? "FALSE" : "" })))); };

  // ---- typing in a cell -----------------------------------------------------
  const raw = (r = cur.r, c = cur.c) => S().m[r]?.[c] ?? "";
  const start = (text: string, mode: Edit["mode"], point: Edit["point"] = null) => { if (!edit) return; setCutAt(null); setCaret(text.length); setPickAt(0); setEd({ text, mode, before: snap(), tab: t, at: cur, point }); };
  const type = (text: string, pre?: number) => {
    if (!edRef.current) start("", "type");
    const e = edRef.current!;
    setEd({ ...e, text, point: null, pre });
    setPickAt(0);
    clearTimeout(timer.current);
    // Words save as they're typed (a big sheet waits for a short stop); a formula only once it's finished.
    const words = text.slice(0, pre);
    if (isFormula(text) || (now.current.b.tabs[e.tab]!.m[e.at.r]?.[e.at.c] ?? "") === words) return;
    const go = () => emit(put(now.current.b.tabs[e.tab]!, [{ ...e.at, t: words }]), null, e.tab);
    if (cost.current > 20) timer.current = setTimeout(go, 400); else go();
  };
  function commit(all = false) {
    const e = edRef.current;
    if (!e) return;
    clearTimeout(timer.current);
    setEd(null);
    if (t !== e.tab) { setTabAt(e.tab); setSel(e.before.sel); }
    const base = now.current.b.tabs[e.tab]!, at = e.at, f = base.c[`${at.r}:${at.c}`] ?? {}, was = e.before.b.tabs[e.tab]!.m[at.r]?.[at.c] ?? "";
    const back = () => { if (now.current.b !== e.before.b) emitBook(e.before.b, null); };
    let y = e.text, look: CellFmt | undefined;
    const fresh = y !== was;
    if (isFormula(y.trim())) y = tidyFormula(y, names);
    else if (y[0] === "'" && y[1] !== "=" && fresh) { y = y.slice(1); look = { ...f, nf: "x" }; } // 'like this: just words
    else if (f.dd !== undefined && y.trim() && fresh) {
      const list = base.o?.[f.dd] ?? [], hit = list.find((q) => q.toLowerCase() === y.trim().toLowerCase());
      if (hit === undefined && list.length) { toast("Pick one of the choices in this cell’s dropdown.", { error: true }); return back(); }
      y = hit ?? y;
    } else if (f.cb && y.trim()) y = YES.test(y.trim()) ? "TRUE" : NO.test(y.trim()) ? "FALSE" : y;
    else if (f.nf === "p" && !y.includes("%") && parseNum(y) !== null && fresh) y = `${y.trim()}%`;
    const rule = f.vr === undefined ? undefined : base.x?.vr?.[f.vr];
    if (rule?.no && fresh && !isFormula(y) && !checkOk(rule, y)) { toast(rule.tip || "This cell has a rule, and that doesn’t fit it.", { error: true }); return back(); }
    if (y === was && !look && !all) return back();
    const cells = all && t === e.tab ? cellsIn() : [at];
    emit(put(base, cells.map((q) => ({ ...q, t: isFormula(y) ? moveRefs(y, q.r - at.r, q.c - at.c) : y, ...(look ? { f: look } : {}) }))), e.before, e.tab);
  }
  const cancel = () => { const e = edRef.current; clearTimeout(timer.current); setEd(null); if (!e) return; if (t !== e.tab) { setTabAt(e.tab); setSel(e.before.sel); } if (now.current.b !== e.before.b) emitBook(e.before.b, null); };
  const focus = () => { ta.current?.focus({ preventScroll: true }); setOn(true); };
  // In a formula, clicking a cell or pressing an arrow puts its name in.
  const box = () => (edRef.current?.mode === "bar" ? bar.current : ta.current);
  const canPoint = () => { const e = edRef.current; if (!e || !/^=/.test(e.text)) return false; const at = box()?.selectionStart ?? e.text.length, before = e.text.slice(0, at); return !!e.point || (before.split('"').length % 2 === 1 && /[=+\-*/^(,:;&<>{]\s*$/.test(before)); };
  const point = (from: At, to: At, lines?: "r" | "c") => {
    const e = edRef.current!, at0 = box()?.selectionStart ?? e.text.length, at = e.point ?? { start: at0, end: at0 }, q = whole(boxOf(from, to));
    const name = lines === "c" ? `${colName(q.c1)}:${colName(q.c2)}` : lines === "r" ? `${q.r1 + 1}:${q.r2 + 1}` : areaText(mergeAt(q.r1, q.c1) && String(area(q)) === String(mergeAt(q.r1, q.c1)) ? [q.r1, q.c1, q.r1, q.c1] : area(q));
    const word = (e.tab === t ? "" : tabRef(names[t]!)) + name;
    caretTo.current = at.start + word.length;
    setCaret(at.start + word.length);
    setEd({ ...e, text: e.text.slice(0, at.start) + word + e.text.slice(at.end), point: { start: at.start, end: at.start + word.length, from, to } });
  };
  // The words already in this column that start the same way: offered as you type.
  const rest = (typed: string): string | null => {
    const low = typed.toLowerCase(), hits = new Set<string>();
    if (typed.trim().length < 1 || parseNum(typed) !== null) return null;
    for (const d of [-1, 1]) for (let r = cur.r + d, n = 0; r >= 0 && r < R && vals[r]?.[cur.c] && n < 500; r += d, n++) { const v = raw(r); if (v.length > typed.length && !isFormula(v) && !v.includes("\n") && parseNum(v) === null && v.toLowerCase().startsWith(low)) hits.add(v); }
    return hits.size === 1 ? [...hits][0]! : null;
  };
  const onType = (e: React.ChangeEvent<HTMLTextAreaElement | HTMLInputElement>) => {
    const v = e.target.value, how = (e.nativeEvent as InputEvent).inputType;
    setCaret(e.target.selectionStart ?? v.length);
    const more = how === "insertText" && e.target === ta.current && e.target.selectionStart === v.length && !isFormula(v) && fmtAt(cur.r, cur.c).dd === undefined ? rest(v) : null;
    if (more) type(v + more.slice(v.length), v.length); else type(v);
  };
  // The functions and names that start with what's being typed, and what the one being filled in wants.
  const typing = ed && ed.text[0] === "=" ? ed.text.slice(0, ed.point ? ed.point.end : caret) : "", quoted = typing.split('"').length % 2 === 0;
  const word = !quoted && !ed?.point ? /(?:^=|[=(,;+\-*/&<>^{\s])([A-Za-z_][A-Za-z0-9_.]*)$/.exec(typing)?.[1] ?? "" : "";
  const offers = useMemo(() => { const w = word.toUpperCase(); return w ? [...Object.keys(book.nr).filter((n) => n.toUpperCase().startsWith(w)), ...OFTEN.filter((n) => n.startsWith(w)), ...FUNCS.filter((n) => n.startsWith(w) && !OFTEN.includes(n))].slice(0, 8) : []; }, [word, book.nr]);
  const inFn = useMemo(() => { let depth = 0; const p = typing.replace(/"(?:[^"]|"")*"?/g, (q) => "_".repeat(q.length)); for (let i = p.length - 1; i >= 0; i--) { if (p[i] === ")") depth++; else if (p[i] === "(") { if (depth) depth--; else { const n = /([A-Z][A-Z0-9.]*)$/i.exec(p.slice(0, i))?.[1]?.toUpperCase(); if (n && fnHelp(n)) return n; } } } return ""; }, [typing]);
  const accept = (name: string) => {
    const e = edRef.current!, at = caret, fn = !Object.hasOwn(book.nr, name) && !!fnHelp(name), put2 = fn ? `${name}(` : name, tail = e.text.slice(at);
    caretTo.current = at - word.length + put2.length;
    setCaret(caretTo.current);
    setEd({ ...e, text: e.text.slice(0, at - word.length) + put2 + (fn && tail[0] === "(" ? tail.slice(1) : tail), point: null });
    box()?.focus({ preventScroll: true });
  };

  // ---- moving ---------------------------------------------------------------
  const select = (a: At, to: At = a, keep: Box[] = []) => setSel({ cur: anchor(inside(a)), end: inside(to), more: keep });
  const goTab = (i: number) => {
    if (edRef.current && !canPoint()) commit();
    if (edRef.current) setEd({ ...edRef.current, mode: "bar" });
    sels.current[t] = { cur, end, more };
    setTabAt(i);
    setChartOn(-1);
    setSel(edRef.current && edRef.current.tab === i ? edRef.current.before.sel : sels.current[i] ?? HOME);
    requestAnimationFrame(() => { if (wrap.current?.querySelector(".sh-ren")) return; if (edRef.current) bar.current?.focus(); else focus(); }); // a double click is naming the tab
  };
  // One step (or a jump to the edge of what's filled in) from a cell.
  const stepFrom = (from: At, dr: number, dc: number, jump = false): At => {
    const g = mergeAt(from.r, from.c), a = g ? { r: dr > 0 ? g[2] : dr < 0 ? g[0] : from.r, c: dc > 0 ? g[3] : dc < 0 ? g[1] : from.c } : from;
    const one = (p: At): At => (dr ? { ...p, r: nextIn(visible, p.r, dr) } : { ...p, c: nextIn(cols, p.c, dc) });
    if (!jump) return one(a);
    const has = (p: At) => !!vals[p.r]?.[p.c], same = (p: At, q: At) => p.r === q.r && p.c === q.c;
    let p = one(a);
    const run = has(a) && has(p);
    for (;;) { const q = one(p); if (same(p, q) || (run ? !has(q) : has(p))) return p; p = q; }
  };
  const move = (dr: number, dc: number, extend = false, jump = false) => {
    tabFrom.current = null;
    if (!extend) return select(stepFrom(cur, dr, dc, jump));
    let to = stepFrom(end, dr, dc, jump);
    // Inside a merged cell a step may change nothing: go on until it does.
    for (let i = 0; i < 60 && String(area(whole(boxOf(cur, to)))) === String(area(b)); i++) { const q = stepFrom(to, dr, dc); if (q.r === to.r && q.c === to.c) break; to = q; }
    setSel({ cur, end: to, more });
  };
  // Tab and Enter inside picked cells go around them; Enter after Tabs goes back under the first one.
  const around = (down: boolean, back: boolean) => {
    const list = down ? cols.filter((c) => c >= b.c1 && c <= b.c2).flatMap((c) => inBox().map((r) => ({ r, c }))) : inBox().flatMap((r) => cols.filter((c) => c >= b.c1 && c <= b.c2).map((c) => ({ r, c })));
    const own = list.filter(({ r, c }) => { const g = cover?.get(`${r}:${c}`); return !g || (g.r === r && g.c === c); }), i = own.findIndex((q) => q.r === cur.r && q.c === cur.c), to = own[(i + (back ? -1 : 1) + own.length) % own.length] ?? cur;
    // The picked block stays: its far corner is kept opposite the cell.
    setSel({ cur: to, end: { r: b.r2, c: b.c2 }, more });
    setHold({ b, cur: to });
  };
  const [hold, setHold] = useState<{ b: Box; cur: At } | null>(null); // going around a block with Enter or Tab
  const held = hold && hold.cur.r === cur.r && hold.cur.c === cur.c && end.r === hold.b.r2 && end.c === hold.b.c2 ? hold.b : null;
  if (held) { b.r1 = held.r1; b.c1 = held.c1; b.r2 = held.r2; b.c2 = held.c2; }
  const onTab = (back: boolean): boolean => {
    if (!single || held) { around(false, back); return true; }
    if (tabFrom.current === null) tabFrom.current = cur.c;
    const keep = tabFrom.current, to = stepFrom(cur, 0, back ? -1 : 1);
    if (to.c === cur.c && to.r === cur.r) return false;
    select(to);
    tabFrom.current = keep;
    return true;
  };
  const onEnter = (back: boolean) => {
    if (!single || held) return around(true, back);
    const c = tabFrom.current, to = stepFrom(cur, back ? -1 : 1, 0);
    select(c === null ? to : { r: to.r, c });
    tabFrom.current = c;
  };
  // Keep the moving corner in sight, past what stays put.
  const looked = useRef("");
  useLayoutEffect(() => {
    const el = scroll.current, k = `${t}:${end.r}:${end.c}:${cur.r}:${cur.c}`;
    if (!el || !on || looked.current === k) return;
    looked.current = k;
    const p = held ? cur : end, seeR = !(allRows && !allCols), seeC = !(allCols && !allRows);
    if (p.r >= fr && seeR) { const y = tops[p.r]!, y2 = tops[p.r + 1]!; if (y - tops[fr]! < el.scrollTop) el.scrollTop = y - tops[fr]!; else if (y2 + HH > el.scrollTop + el.clientHeight) el.scrollTop = y2 + HH - el.clientHeight + 1; }
    if (p.c >= fc && seeC) { const y = lefts[p.c]!, y2 = lefts[p.c + 1]!; if (y - lefts[fc]! < el.scrollLeft) el.scrollLeft = y - lefts[fc]!; else if (y2 + RN > el.scrollLeft + el.clientWidth) el.scrollLeft = Math.min(y - lefts[fc]!, y2 + RN - el.clientWidth + 1); }
  });
  const tdAt = (r: number, c: number) => scroll.current?.querySelector<HTMLElement>(`[data-k="${r}:${c}"]`) ?? null;
  // Where a block is among the cells. What stays put moves along with the scrolling, and is drawn above the rest.
  const stuck = (q: Box) => q.r1 < fr || q.c1 < fc;
  const rect = (q: Box) => {
    const sx = scroll.current?.scrollLeft ?? 0, sy = scroll.current?.scrollTop ?? 0;
    const l = lefts[q.c1]! + (q.c1 < fc ? sx : 0), top = tops[q.r1]! + (q.r1 < fr ? sy : 0), r = q.c2 < fc ? lefts[q.c2 + 1]! + sx : q.c1 < fc ? Math.max(lefts[q.c2 + 1]!, lefts[fc]! + sx) : lefts[q.c2 + 1]!, y = q.r2 < fr ? tops[q.r2 + 1]! + sy : q.r1 < fr ? Math.max(tops[q.r2 + 1]!, tops[fr]! + sy) : tops[q.r2 + 1]!;
    return { left: RN + l, top: HH + top, width: r - l, height: y - top, ...(stuck(q) ? { zIndex: 4 } : {}) };
  };
  // The typing box sits on top of the cell.
  useLayoutEffect(() => {
    const el = ta.current, sc = scroll.current, e = ed ?? { at: cur, tab: t, text: "" };
    if (!el || !sc) return;
    const g = mergeAt(e.at.r, e.at.c), q = rect(g ? { r1: g[0], c1: g[1], r2: g[2], c2: g[3] } : { r1: e.at.r, r2: e.at.r, c1: e.at.c, c2: e.at.c });
    const left = q.left, top = q.top;
    Object.assign(el.style, { left: `${left}px`, top: `${top}px`, width: `${q.width}px`, height: `${q.height}px` });
    if (ed && ed.tab === t) {
      const f = s.c[`${ed.at.r}:${ed.at.c}`], room = sc.scrollLeft + sc.clientWidth - left - 4;
      el.style.width = `${Math.max(q.width, Math.min(f?.w ? q.width : textWidth(ed.text, isFormula(ed.text) ? undefined : f) + 22, room, 520))}px`;
      el.style.height = "0px";
      el.style.height = `${Math.max(q.height, Math.min(260, el.scrollHeight + 2))}px`;
    }
  });
  // Opening a cell: the caret goes to the end. A phone shows its keyboard only now.
  useEffect(() => {
    const el = ta.current;
    if (!el || ed?.mode !== "edit") return;
    if (touch.current) { reopen.current = true; el.blur(); reopen.current = false; }
    el.focus({ preventScroll: true });
    if (caretTo.current === null) el.setSelectionRange(el.value.length, el.value.length);
  }, [ed?.mode]);
  useLayoutEffect(() => {
    if (!ed) return;
    if (caretTo.current !== null) { box()?.setSelectionRange(caretTo.current, caretTo.current); caretTo.current = null; } else if (ed.pre !== undefined) ta.current?.setSelectionRange(ed.pre, ed.text.length);
  }, [ed]);

  // ---- rows and columns -----------------------------------------------------
  const fit = (what: "rows" | "cols", n: number) => {
    const room = what === "rows" ? max.rows + 1 - S().m.length : max.cols - (S().m[0]?.length ?? 0);
    if (room >= n) return true;
    toast(what === "rows" ? `A sheet holds ${max.rows + 1} rows.` : `A sheet holds ${max.cols} columns.`, { error: true });
    return false;
  };
  const addRows = (after: boolean) => {
    commit();
    const n = b.r2 - b.r1 + 1, at = after ? b.r2 + 1 : b.r1;
    if (!fit("rows", n)) return;
    const base = at === 0 ? modern(S()) : S(), g = grow(base, Math.min(at, max.rows + 1 - n), 1), to = Math.min(at, g.m.length), like = after ? b.r2 : b.r1;
    const next = insertRows(g, to, n);
    // A new row looks like the one it was added from: colors, checkboxes and dropdowns (not its notes and links).
    const looks = Object.entries(g.c).filter(([k]) => k.startsWith(`${like}:`)).map(([k, f]) => { const y = { ...f }; delete y.nt; delete y.ln; return [k, y] as const; });
    emitLines(looks.length ? { ...next, c: { ...next.c, ...Object.fromEntries(looks.flatMap(([k, f]) => Array.from({ length: n }, (_, i) => [`${to + i}:${k.split(":")[1]}`, f]))) } } : next, [{ axis: "r", at: to, n }]);
    if (allCols) select({ r: at, c: 0 }, { r: at + n - 1, c: nC - 1 }); else select({ r: at, c: b.c1 }, { r: at + n - 1, c: b.c2 });
    focus();
  };
  const addCols = (after: boolean) => {
    commit();
    const n = b.c2 - b.c1 + 1, at = after ? b.c2 + 1 : b.c1;
    if (!fit("cols", n)) return;
    const g = grow(S(), 1, Math.min(at, max.cols - n)), to = Math.min(at, g.m[0]!.length), like = after ? b.c2 : b.c1, next = insertCols(g, to, n);
    const looks = Object.entries(g.c).filter(([k]) => k.endsWith(`:${like}`)).map(([k, f]) => { const y = { ...f }; delete y.nt; delete y.ln; return [k, y] as const; });
    emitLines({ ...next, c: { ...next.c, ...Object.fromEntries(looks.flatMap(([k, f]) => Array.from({ length: n }, (_, i) => [`${k.split(":")[0]}:${to + i}`, f]))) } }, [{ axis: "c", at: to, n }]);
    if (allRows) select({ r: 0, c: at }, { r: nR - 1, c: at + n - 1 }); else select({ r: b.r1, c: at }, { r: b.r2, c: at + n - 1 });
    focus();
  };
  // Lines picked in one block or several, as runs from the last to the first.
  const runs = (list: number[]): [number, number][] => { const out: [number, number][] = []; for (const i of [...new Set(list)].sort((p, q) => p - q)) { const last = out[out.length - 1]; if (last && last[0] + last[1] === i) last[1]++; else out.push([i, 1]); } return out.reverse(); };
  const dropRows = () => {
    commit();
    const list = runs(blocks.flatMap((q) => inBox(q)).filter((r) => r < R));
    if (!list.length) return;
    let next = list.some(([r]) => r === 0) ? modern(S()) : S();
    const ch: Change[] = [];
    for (const [r, n] of list) { next = deleteRows(next, r, n); ch.push({ axis: "r", at: r, n: -n }); }
    if (!next.m.length) next = { ...next, m: [Array.from({ length: C }, () => "")] };
    const z = next.x?.z;
    emitLines(z && z[0] ? { ...next, x: { ...next.x, z: [Math.max(0, z[0] - list.reduce((a, [r, n]) => a + Math.max(0, Math.min(z[0], r + n) - r), 0)), z[1]] } } : next, ch);
    select({ r: Math.min(b.r1, next.m.length), c: cur.c });
    focus();
  };
  const dropCols = () => {
    commit();
    const list = runs(blocks.flatMap((q) => cols.filter((c) => c >= q.c1 && c <= q.c2)).filter((c) => c < C));
    if (!list.length) return;
    if (list.reduce((a, [, n]) => a + n, 0) >= C) return void toast("Keep at least one column.");
    let next = S();
    const ch: Change[] = [];
    for (const [c, n] of list) { next = deleteCols(next, c, n); ch.push({ axis: "c", at: c, n: -n }); }
    emitLines(next, ch);
    select({ r: cur.r, c: b.c1 });
    focus();
  };
  const hideLines = (axis: "r" | "c") => {
    commit();
    const list = blocks.flatMap((q) => (axis === "r" ? inBox(q) : cols.filter((c) => c >= q.c1 && c <= q.c2)));
    if (list.length >= (axis === "r" ? visible : cols).length) return void toast(axis === "r" ? "Keep at least one row in sight." : "Keep at least one column in sight.");
    const k = axis === "r" ? "hr" : "hc";
    setX({ [k]: [...new Set([...(S().x?.[k] ?? []), ...list])].sort((p, q) => p - q) }, grow(S(), axis === "r" ? Math.min(nR, Math.max(...list) + 1) : 1, axis === "c" ? Math.max(...list) + 1 : 1));
    select(axis === "r" ? { r: nextIn(visible.filter((r) => !list.includes(r)), Math.max(...list), 1), c: 0 } : { r: 0, c: nextIn(cols.filter((c) => !list.includes(c)), Math.max(...list), 1) });
    focus();
  };
  const showLines = (axis: "r" | "c", from: number, n: number) => { commit(); const k = axis === "r" ? "hr" : "hc", left = (S().x?.[k] ?? []).filter((i) => i < from || i >= from + n); setX({ [k]: left.length ? left : undefined }); focus(); };
  const freeze = (r: number, c: number) => {
    commit();
    const cut = x?.g?.some((g) => (r > g[0] && r <= g[2]) || (c > g[1] && c <= g[3]));
    if (cut) return void toast("A merged cell is in the way. Unmerge it first, or freeze past it.", { error: true });
    const base = modern(S());
    setX({ z: [Math.min(r, 50), Math.min(c, 20)] }, base);
    focus();
  };
  // ---- moving whole rows and columns ------------------------------------------
  const moveTo = (axis: "r" | "c", from: number, n: number, to: number) => {
    commit();
    if (axis === "r" && x?.fl && off.size) return void toast("Turn off the filter first, then move them.");
    if ((to >= from && to <= from + n) || to < 0) return;
    if (x?.g?.some((g) => (axis === "r" ? (to > g[0] && to <= g[2]) || (from > g[0] && from <= g[2]) || (from + n > g[0] && from + n <= g[2]) : (to > g[1] && to <= g[3]) || (from > g[1] && from <= g[3]) || (from + n > g[1] && from + n <= g[3])))) return void toast("That would split a merged cell. Unmerge it first.", { error: true });
    const most = axis === "r" ? max.rows + 1 : max.cols, need = Math.min(most, Math.max(from + n, to));
    const base = axis === "r" && (from === 0 || to === 0) ? modern(S()) : S(), g = grow(base, axis === "r" ? need : 1, axis === "c" ? need : 1);
    emitLines((axis === "r" ? moveRows : moveCols)(g, from, n, to), [{ axis, from, n, to }]);
    const at = to > from ? to - n : to;
    if (axis === "r") select({ r: at, c: 0 }, { r: at + n - 1, c: nC - 1 });
    else select({ r: 0, c: at }, { r: nR - 1, c: at + n - 1 });
    focus();
  };
  // One drag: follows the mouse, scrolls near the edges, Esc stops it.
  const track = (onMove: (x: number, y: number) => void, onEnd: (ok: boolean) => void) => {
    let px = -1, py = -1, frame = 0;
    const roll = () => {
      const el = scroll.current;
      if (el && px >= 0) {
        const q = el.getBoundingClientRect(), dx = px < q.left + RN + 10 && el.scrollLeft ? -12 : px > q.right - 20 ? 12 : 0, dy = py < q.top + HH ? -12 : py > q.bottom - 16 ? 12 : 0, was = [el.scrollLeft, el.scrollTop];
        if (dx) el.scrollLeft += dx;
        if (dy) el.scrollTop += dy;
        if (was[0] !== el.scrollLeft || was[1] !== el.scrollTop) onMove(px, py);
      }
      frame = requestAnimationFrame(roll);
    };
    const go = (e: PointerEvent) => { if (px < 0) { px = e.clientX; py = e.clientY; frame = requestAnimationFrame(roll); } px = e.clientX; py = e.clientY; onMove(px, py); };
    const stop = (ok: boolean) => { cancelAnimationFrame(frame); window.removeEventListener("pointermove", go); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", no); window.removeEventListener("keydown", esc, true); onEnd(ok); };
    const up = () => stop(true), no = () => stop(false), esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); stop(false); } };
    window.addEventListener("pointermove", go);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", no);
    window.addEventListener("keydown", esc, true);
  };
  // The cell under a point; past the sheet's edge it's the nearest one in sight.
  const under = (px: number, py: number): At & { dx: number; dy: number } => {
    const el = scroll.current!, q = el.getBoundingClientRect();
    const find1 = (list: number[], at: number[], p: number) => { let lo = 0, hi = list.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (at[list[m]!]! <= p) lo = m; else hi = m - 1; } return list[lo] ?? 0; };
    const ix = Math.max(0, Math.min(el.clientWidth - 2, px - q.left) - RN), iy = Math.max(0, Math.min(el.clientHeight - 2, py - q.top) - HH);
    const X = ix < lefts[fc]! ? ix : ix + el.scrollLeft, Y = iy < tops[fr]! ? iy : iy + el.scrollTop, c = find1(cols, lefts, X), r = find1(visible, tops, Y);
    return { r, c, dx: X - (lefts[c]! + lefts[c + 1]!) / 2, dy: Y - (tops[r]! + tops[r + 1]!) / 2 };
  };
  const dragLine = (axis: "r" | "c", clicked: number) => {
    const from = axis === "r" ? b.r1 : b.c1, n = axis === "r" ? b.r2 - b.r1 + 1 : b.c2 - b.c1 + 1;
    let to = -1;
    track((px, py) => {
      const at = under(px, py);
      if (to < 0 && (axis === "r" ? at.r === clicked : at.c === clicked)) return;
      to = axis === "r" ? at.r + (at.dy > 0 ? 1 : 0) : at.c + (at.dx > 0 ? 1 : 0);
      setDrop({ axis, at: to });
    }, (ok) => {
      setDrop(null);
      if (to >= 0) { if (ok) moveTo(axis, from, n, to); }
      else if (ok) { if (axis === "r") select({ r: clicked, c: 0 }, { r: clicked, c: nC - 1 }); else select({ r: 0, c: clicked }, { r: nR - 1, c: clicked }); }
    });
  };

  // ---- dragging the corner to fill, or the edge to move ---------------------------
  const fillInto = (to: Box) => {
    commit();
    const from = trim(b), rs = inBox(from), down = to.r1 !== from.r1 || to.r2 !== from.r2;
    if (!rs.length) return;
    const src = S(), line = cols.filter((c) => c >= from.c1 && c <= from.c2);
    const lines: { cells: At[]; into: { i: number; at: At }[] }[] = down
      ? line.map((c) => ({ cells: rs.map((r) => ({ r, c })), into: [...visible.filter((r) => r > from.r2 && r <= to.r2).map((r, i) => ({ i: rs.length + i, at: { r, c } })), ...visible.filter((r) => r < from.r1 && r >= to.r1).reverse().map((r, i) => ({ i: -1 - i, at: { r, c } }))] }))
      : rs.map((r) => ({ cells: line.map((c) => ({ r, c })), into: [...cols.filter((c) => c > from.c2 && c <= to.c2).map((c, i) => ({ i: line.length + i, at: { r, c } })), ...cols.filter((c) => c < from.c1 && c >= to.c1).reverse().map((c, i) => ({ i: -1 - i, at: { r, c } }))] }));
    const list = lines.flatMap(({ cells, into }) => {
      const words = cells.map((q) => src.m[q.r]?.[q.c] ?? ""), plainWords = !words.some(isFormula);
      return into.map(({ i, at }) => {
        const k = ((i % cells.length) + cells.length) % cells.length, o = cells[k]!, w = words[k]!;
        return { ...at, t: isFormula(w) ? moveRefs(w, at.r - o.r, at.c - o.c) : plainWords ? fillValue(words, i) : w, f: src.c[`${o.r}:${o.c}`] ?? null };
      });
    });
    if (!list.length) return;
    emit(put(src, list));
    select({ r: to.r1, c: to.c1 }, { r: to.r2, c: to.c2 });
    focus();
  };
  const dragFill = () => {
    const from = trim(b);
    let to: Box | null = null;
    track((px, py) => {
      const at = under(px, py), dr = at.r > from.r2 ? at.r - from.r2 : at.r < from.r1 ? at.r - from.r1 : 0, dc = at.c > from.c2 ? at.c - from.c2 : at.c < from.c1 ? at.c - from.c1 : 0;
      to = !dr && !dc ? null : Math.abs(dr) >= Math.abs(dc) ? { ...from, r1: Math.min(from.r1, at.r), r2: Math.max(from.r2, at.r) } : { ...from, c1: Math.min(from.c1, at.c), c2: Math.max(from.c2, at.c) };
      setRing(to);
    }, (ok) => { setRing(null); if (ok && to) fillInto(to); });
  };
  const relocate = (from: number, box2: Area, r: number, c: number) => {
    if (r + box2[2] - box2[0] > max.rows || c + box2[3] - box2[1] >= max.cols) return void toast("There’s no room for these cells there.", { error: true });
    emitBook(moveBlock(now.current.b, from, box2, t, r, c));
    select({ r, c }, { r: r + box2[2] - box2[0], c: c + box2[3] - box2[1] });
  };
  const dragCells = (e: React.PointerEvent) => {
    if (e.button !== 0 || touch.current) return;
    e.preventDefault();
    e.stopPropagation();
    commit();
    const from = trim(b), grab = under(e.clientX, e.clientY), gr = Math.max(from.r1, Math.min(from.r2, grab.r)), gc = Math.max(from.c1, Math.min(from.c2, grab.c));
    let to: Box | null = null;
    track((px, py) => {
      const at = under(px, py), r = Math.max(0, from.r1 + at.r - gr), c = Math.max(0, from.c1 + at.c - gc);
      to = r === from.r1 && c === from.c1 ? null : { r1: r, c1: c, r2: Math.min(nR - 1, r + from.r2 - from.r1), c2: Math.min(nC - 1, c + from.c2 - from.c1) };
      setRing(to);
    }, (ok) => { setRing(null); if (ok && to) relocate(t, area(from), to.r1, to.c1); focus(); });
  };
  // A double click on the corner fills down as far as the column beside it goes.
  const fillDown = () => {
    const from = trim(b), deep = (c: number) => { let r = from.r2; while (c >= 0 && vals[r + 1]?.[c]) r++; return r; };
    const left = deep(from.c1 - 1), r2 = left > from.r2 ? left : deep(from.c2 + 1);
    if (r2 > from.r2) fillInto({ ...from, r2 });
  };

  // ---- checkboxes and dropdowns --------------------------------------------------
  // Picked whole columns take some empty rows too, so the next rows are ready. The headings stay out of it.
  const targets = () => { const top = Math.max(zr, 1); return lister(blocks.map((q) => (high(q) ? { ...q, r1: top, r2: Math.min(nR - 1, max.rows, Math.max(R + 4, 17)), c2: wide(q) ? Math.max(0, C - 1) : q.c2 } : { ...q, c2: wide(q) ? Math.max(0, C - 1) : q.c2 }))); };
  const isOn = (r: number, c: number) => (now.current.w[t]!.v[r]?.[c] ?? "") === "TRUE";
  const boxes = () => {
    commit();
    const list = targets();
    if (list.every(({ r, c }) => fmtAt(r, c).cb)) return void emit(put(S(), list.map(({ r, c }) => { const f = { ...fmtAt(r, c), cb: undefined }, y = raw(r, c); return { r, c, f: lean(f), ...(y === "TRUE" || y === "FALSE" ? { t: "" } : {}) }; })));
    let kept = 0;
    const next = list.flatMap(({ r, c }) => {
      const y = raw(r, c), f = lean({ ...fmtAt(r, c), cb: 1 as const, dd: undefined })!;
      if (isFormula(y)) return [{ r, c, f }];
      if (!YES.test(y.trim()) && !NO.test(y.trim())) { kept++; return []; }
      return [{ r, c, f, t: YES.test(y.trim()) ? "TRUE" : "FALSE" }];
    });
    if (next.length) emit(put(S(), next));
    if (kept) toast(`${kept} cell${kept === 1 ? " has" : "s have"} words in ${kept === 1 ? "it" : "them"} and stayed as ${kept === 1 ? "it was" : "they were"}.`);
    focus();
  };
  const tick1 = (list: At[]) => {
    const own = list.filter(({ r, c }) => fmtAt(r, c).cb && !isFormula(raw(r, c)));
    if (!own.length) return false;
    const to = own.every(({ r, c }) => isOn(r, c)) ? "FALSE" : "TRUE";
    emit(put(S(), own.map((q) => ({ ...q, t: to }))));
    return true;
  };
  const listOf = (r: number, c: number) => { const i = fmtAt(r, c).dd; return i === undefined ? null : S().o?.[i] ?? []; };
  const openList = (at: At) => { const q = tdAt(at.r, at.c)?.getBoundingClientRect(); if (q) setPop({ kind: "dd", x: q.left, y: q.bottom + 2 }); };

  // ---- find and replace ------------------------------------------------------------
  const hits = useMemo(() => {
    const q = find?.q ?? "";
    if (!q) return [];
    const low = q.toLowerCase(), has = (v: string) => { const a = find!.exact ? v : v.toLowerCase(), z = find!.exact ? q : low; return find!.whole ? a === z : a.includes(z); };
    return (find!.all ? book.tabs.map((_, i) => i) : [t]).flatMap((i) => {
      const m = book.tabs[i]!, v = live.w[i]!.v, out = i === t ? off : rowsOff(m, v);
      return m.m.flatMap((row, r) => (out.has(r) ? [] : row.flatMap((y, c) => { const f = m.c[`${r}:${c}`], w = v[r]?.[c] ?? ""; return w && !f?.cb && (has(show(w, f)) || has(y)) ? [{ i, r, c }] : []; })));
    });
  }, [find, live, book, off, t]);
  const hitSet = useMemo(() => { if (!hits.length) return null; const m = new Map<number, string>(); for (const q of hits) if (q.i === t) m.set(q.r, `${m.get(q.r) ?? ","}${q.c},`); return m; }, [hits, t]);
  const hitAt = hits.findIndex((q) => q.i === t && q.r === cur.r && q.c === cur.c);
  const nextHit = (d: 1 | -1) => {
    if (!hits.length) return;
    const after = hits.findIndex((q) => q.i > t || (q.i === t && (q.r > cur.r || (q.r === cur.r && q.c > cur.c)))), i = hitAt >= 0 ? hitAt + d : d > 0 ? (after < 0 ? 0 : after) : (after < 0 ? hits.length : after) - 1, to = hits[(i + hits.length) % hits.length]!;
    if (to.i !== t) { sels.current[t] = { cur, end, more }; setTabAt(to.i); }
    setSel({ cur: { r: to.r, c: to.c }, end: { r: to.r, c: to.c }, more: [] });
    setOn(true);
  };
  const swap = (list: { i: number; r: number; c: number }[]) => {
    if (!find?.q) return 0;
    const re = new RegExp(find.q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), find.exact ? "g" : "gi");
    let n = 0;
    const tabs = now.current.b.tabs.map((m, i) => { const next = list.filter((q) => q.i === i).flatMap(({ r, c }) => { const y = m.m[r]?.[c] ?? ""; if (isFormula(y)) return []; const z = y.replace(re, () => find.to); return z === y ? [] : [{ r, c, t: z }]; }); n += next.length; return next.length ? put(m, next) : m; });
    if (n) emitBook({ ...now.current.b, tabs });
    return n;
  };
  const replaceOne = () => { if (hitAt < 0) return nextHit(1); if (!swap([hits[hitAt]!])) toast("This cell is a formula or a formatted number. Change it by typing in it."); nextHit(1); };
  const replaceAll = () => { const n = swap(hits), left = hits.length - n; toast(n ? `Replaced in ${n} cell${n === 1 ? "" : "s"}.${left ? ` ${left} with a formula or a formatted number stayed as ${left === 1 ? "it was" : "they were"}.` : ""}` : "Nothing was replaced."); };
  const openFind = (replace: boolean) => { commit(); setFind({ q: find?.q ?? "", to: find?.to ?? "", exact: find?.exact ?? false, whole: find?.whole ?? false, all: find?.all ?? false, replace: replace && edit }); requestAnimationFrame(() => { const el = wrap.current?.querySelector<HTMLInputElement>("[data-find]"); el?.focus(); el?.select(); }); };

  // ---- sorting, filters, totals ------------------------------------------------
  const sortNow = (from: number, to: number, by: { c: number; down: boolean }[], c1?: number, c2?: number) => {
    commit();
    to = Math.min(to, dR - 1, S().m.length - 1);
    if (to <= from) return void toast("There’s nothing to sort here.");
    if (x?.g?.some((g) => g[0] <= to && g[2] >= from)) return void toast("Unmerge the merged cells first, then sort.", { error: true });
    emit(sortRows(S(), from, to, by, c1, c2, now.current.w[t]!.v));
    focus();
  };
  // Picked cells sort on their own; otherwise the whole sheet does, under the rows that stay put.
  const sort = (down: boolean, c = cur.c) => { const part = !single && !allRows && b.r2 > b.r1 && !allCols; if (part) sortNow(b.r1, b.r2, [{ c, down }], b.c1, Math.min(b.c2, C - 1)); else sortNow(zr, dR - 1, [{ c, down }]); };
  const fl = x?.fl;
  const toggleFilter = () => {
    commit();
    if (fl) { setX({ fl: undefined }); return focus(); }
    const q = single || allRows ? regionOf(vals, dR ? Math.min(cur.r, dR - 1) : 0, Math.min(cur.c, Math.max(0, dC - 1))) : area(trim(b));
    if (!dR) return void toast("Type something first, then add a filter.");
    setX({ fl: { r: single || !allRows ? q[0] : Math.max(0, zr - 1), c1: allRows ? b.c1 : q[1], c2: allRows ? Math.min(b.c2, C - 1) : q[3] } });
    focus();
  };
  const setCol = (c: number, y: ColFilter) => { const h = { ...fl!.h }; if (y.v?.length || y.k) h[c] = y; else delete h[c]; setX({ fl: { ...fl!, h: Object.keys(h).length ? h : undefined } }); };
  const total = (fn: string) => {
    commit();
    const q = trim(b), v = now.current.w[t]!.v, n = (r: number, c: number) => { const y = v[r]?.[c] ?? ""; return y !== "" && parseNum(y) !== null; };
    if (q.r2 > q.r1) {
      // A block of numbers: each column's total goes right under it.
      const last = q.r2, cs = cols.filter((c) => c >= q.c1 && c <= q.c2 && Array.from({ length: last - q.r1 + 1 }, (_, i) => q.r1 + i).some((r) => n(r, c)));
      let to = last + 1;
      if (cs.every((c) => !raw(last, c))) to = last;
      while (cs.some((c) => raw(to, c))) to++;
      if (!cs.length || to > max.rows) return void toast("Pick some numbers first.");
      emit(put(S(), cs.map((c) => ({ r: to, c, t: `=${fn}(${cellName(q.r1, c)}:${cellName(Math.min(last, to - 1), c)})` }))));
      select({ r: to, c: cs[0]! }, { r: to, c: cs[cs.length - 1]! });
    } else if (q.c2 > q.c1) {
      const to = q.c2 + 1;
      if (to >= max.cols) return void toast("There’s no room to the right.");
      emit(put(S(), [{ r: cur.r, c: to, t: `=${fn}(${cellName(q.r1, q.c1)}:${cellName(q.r1, q.c2)})` }]));
      select({ r: cur.r, c: to });
    } else {
      // One cell: the numbers right above it, or to its left.
      let a = cur.r, l = cur.c;
      while (a > 0 && n(a - 1, cur.c)) a--;
      while (l > 0 && n(cur.r, l - 1)) l--;
      const range = a < cur.r ? `${cellName(a, cur.c)}:${cellName(cur.r - 1, cur.c)}` : l < cur.c ? `${cellName(cur.r, l)}:${cellName(cur.r, cur.c - 1)}` : "";
      const p = { start: fn.length + 2, end: fn.length + 2 + range.length };
      caretTo.current = p.end;
      start(`=${fn}(${range}`, "edit", range ? { ...p, from: a < cur.r ? { r: a, c: cur.c } : { r: cur.r, c: l }, to: a < cur.r ? { r: cur.r - 1, c: cur.c } : { r: cur.r, c: cur.c - 1 } } : null);
    }
    focus();
  };
  const fill = (down: boolean) => {
    commit();
    const q = trim(b), rs = inBox(q), cs = cols.filter((c) => c >= q.c1 && c <= q.c2);
    // One cell takes the one above it (or to its left), as in Google Sheets.
    const alone = down ? rs.length < 2 : cs.length < 2, fr0 = alone ? stepFrom(cur, -1, 0).r : rs[0]!, fc0 = alone ? stepFrom(cur, 0, -1).c : cs[0]!;
    if (alone && (down ? fr0 === cur.r : fc0 === cur.c)) return;
    const list = down ? (alone ? rs : rs.slice(1)).flatMap((r) => cs.map((c) => ({ r, c, fr: fr0, fc: c }))) : rs.flatMap((r) => (alone ? cs : cs.slice(1)).map((c) => ({ r, c, fr: r, fc: fc0 })));
    emit(put(S(), list.map(({ r, c, fr: a, fc: z }) => { const y = raw(a, z); return { r, c, t: isFormula(y) ? moveRefs(y, r - a, c - z) : y, f: S().c[`${a}:${z}`] ?? null }; })));
    focus();
  };

  // ---- merging and borders -------------------------------------------------------
  const merge = (how: "all" | "rows" | "cols" | "none") => {
    commit();
    const q = trim(b), base = grow(S(), q.r2 + 1, q.c2 + 1), left = (base.x?.g ?? []).filter((g) => g[0] > q.r2 || g[2] < q.r1 || g[1] > q.c2 || g[3] < q.c1);
    if (how === "none") { setX({ g: left.length ? left : undefined }, base); return focus(); }
    const made: Area[] = how === "all" ? [area(q)] : how === "rows" ? Array.from({ length: q.r2 - q.r1 + 1 }, (_, i) => [q.r1 + i, q.c1, q.r1 + i, q.c2]) : Array.from({ length: q.c2 - q.c1 + 1 }, (_, i) => [q.r1, q.c1 + i, q.r2, q.c1 + i]);
    const real = made.filter((g) => g[0] < g[2] || g[1] < g[3]);
    if (!real.length) return void toast("Pick more than one cell to merge.");
    if (real.some((g) => (g[0] < zr && g[2] >= zr) || (g[1] < zc && g[3] >= zc))) return void toast("These cells cross what’s frozen. Unfreeze first, or pick fewer.", { error: true });
    // The first filled cell's words stay, as in Google Sheets.
    let lost = 0;
    const cells = real.flatMap((g) => {
      const all: { r: number; c: number; t: string }[] = [];
      for (let r = g[0]; r <= g[2]; r++) for (let c = g[1]; c <= g[3]; c++) all.push({ r, c, t: base.m[r]?.[c] ?? "" });
      const words = all.filter((y) => y.t);
      lost += Math.max(0, words.length - 1);
      return all.map((y, i) => ({ ...y, t: i ? "" : words[0]?.t ?? "" }));
    });
    setX({ g: [...left, ...real] }, put(base, cells));
    select({ r: b.r1, c: b.c1 }, how === "all" ? undefined : { r: b.r2, c: b.c2 });
    if (lost) toast("Only the first cell’s words were kept. Undo brings the rest back.");
    focus();
  };
  const [line, setLine] = useState<{ bs: number; bc?: string }>({ bs: 1 });
  const borders = (how: string) => {
    const q = trim(b);
    setFmt((f, { r, c }) => {
      const g = mergeAt(r, c), r2 = g ? g[2] : r, c2 = g ? g[3] : c, T = r === q.r1, B = r2 >= q.r2, L = c === q.c1, Q = c2 >= q.c2;
      const add = how === "none" ? "" : how === "all" ? "trbl" : how === "outer" ? `${T ? "t" : ""}${Q ? "r" : ""}${B ? "b" : ""}${L ? "l" : ""}` : how === "inner" ? `${T ? "" : "t"}${Q ? "" : "r"}${B ? "" : "b"}${L ? "" : "l"}` : how === "h" ? `${T ? "" : "t"}${B ? "" : "b"}` : how === "v" ? `${L ? "" : "l"}${Q ? "" : "r"}` : how === "t" && T ? "t" : how === "b" && B ? "b" : how === "l" && L ? "l" : how === "r" && Q ? "r" : "";
      if (how === "none") return { ...f, bd: undefined, bs: undefined, bc: undefined };
      return add ? { ...f, bd: [..."trbl"].filter((k) => add.includes(k) || f.bd?.includes(k)).join(""), bs: line.bs > 1 ? line.bs : undefined, bc: line.bc } : f;
    });
  };

  // ---- copy and paste ---------------------------------------------------------
  const picked = () => {
    const q = trim(b), rs = inBox(q).filter((r) => r < Math.max(R, q.r1 + 1)), cs = cols.filter((c) => c >= q.c1 && c <= q.c2);
    const out = rs.map((r) => cs.map((c) => show(vals[r]?.[c] ?? "", s.c[`${r}:${c}`])));
    const esc = (y: string) => y.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;").replace(/\n/g, "<br>"), looks = ruleLooks(t, now.current.b, now.current.w);
    const html = `<table style="border-collapse:collapse">${rs.map((r, i) => `<tr>${cs.map((c, j) => {
      const g = cover?.get(`${r}:${c}`);
      if (g && (g.vr !== r || g.vc !== c)) return "";
      const st = cellStyle({ ...(r === 0 && !x?.z ? { b: 1 } : {}), ...s.c[`${r}:${c}`], ...looks[`${r}:${c}`] }, vals[r]?.[c] ?? "", true), ln = linkIn(s.m[r]?.[c] ?? "", vals[r]?.[c] ?? "", s.c[`${r}:${c}`]), y = esc(out[i]![j]!);
      return `<td${g ? ` rowspan="${g.rs}" colspan="${g.cs}"` : ""} style="${esc(Object.entries(st).map(([k, v]) => `${k.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}:${v}`).join(";"))}">${ln ? `<a href="${esc(ln)}">${y}</a>` : y}</td>`;
    }).join("")}</tr>`).join("")}</table>`;
    const g = (x?.g ?? []).filter((m) => m[0] >= q.r1 && m[2] <= q.r2 && m[1] >= q.c1 && m[3] <= q.c2).map((m): Area => [m[0] - q.r1, m[1] - q.c1, m[2] - q.r1, m[3] - q.c1]);
    return { q, out, html, g, rows: rs.map((r) => cs.map((c): Cell => ({ t: s.m[r]?.[c] ?? "", v: vals[r]?.[c] ?? "", f: s.c[`${r}:${c}`] ?? null, r, c }))) };
  };
  const copy = (e: React.ClipboardEvent, cut: boolean) => {
    if (edRef.current) return;
    e.preventDefault();
    if (more.length && !cut) toast("Only the last block you picked was copied.");
    const p = picked(), text = toTsv(p.out);
    e.clipboardData.setData("text/plain", text);
    e.clipboardData.setData("text/html", p.html);
    clip = { text: text.trim(), rows: p.rows, g: p.g, lists: s.o ?? [], colors: x?.oc ?? [], cut: cut && edit ? { owner: me.current, tab: t, box: area(p.q) } : null };
    setCutAt({ tab: t, box: p.q });
  };
  // Puts cells down from the picked one on: Google's four ways to paste.
  const lay = (src0: Cell[][], g0: Area[], how: PasteMode, mine: typeof clip) => {
    const src = how === "flip" ? Array.from({ length: Math.max(...src0.map((q) => q.length)) }, (_, c) => src0.map((row) => row[c] ?? { t: "", f: null, r: -1, c: -1 })) : src0;
    const g = how === "flip" ? g0.map((m): Area => [m[1], m[0], m[3], m[2]]) : g0;
    // Onto more cells than were copied: repeat it, like Google Sheets.
    const q = trim(b), rs = inBox(q), cs = cols.filter((c) => c >= b.c1), wideNow = cols.filter((c) => c >= q.c1 && c <= q.c2).length;
    const h = src.length, w = Math.max(...src.map((y) => y.length));
    const high2 = rs.length % h === 0 ? Math.max(h, rs.length) : h, wide2 = wideNow % w === 0 ? Math.max(w, wideNow) : w;
    const down = g.length ? Array.from({ length: high2 }, (_, i) => b.r1 + i) : visible.filter((r) => r >= b.r1), right = g.length ? Array.from({ length: wide2 }, (_, i) => b.c1 + i) : cs;
    while (down.length < high2) down.push((down[down.length - 1] ?? nR - 1) + 1);
    while (right.length < wide2) right.push((right[right.length - 1] ?? nC - 1) + 1);
    const list: { r: number; c: number; t?: string; f?: CellFmt | null }[] = [];
    let cutOff = false;
    for (let i = 0; i < high2; i++)
      for (let j = 0; j < wide2; j++) {
        const y = src[i % h]![j % w], r = down[i]!, c = right[j]!;
        if (!y) continue;
        if (r > max.rows || c >= max.cols || (!isFormula(y.t) && y.t.length > max.cell)) cutOff = true;
        if (r > max.rows || c >= max.cols) continue;
        const words = how === "values" ? y.v ?? y.t : isFormula(y.t) ? (y.r >= 0 ? moveRefs(y.t, r - y.r, c - y.c) : tidyFormula(upper(y.t), names)) : y.t;
        list.push({ r, c, ...(how === "look" ? {} : { t: words }), ...(how === "values" ? {} : { f: y.f === undefined ? undefined : y.f && { ...y.f } }) });
      }
    if (!list.length) return;
    // A dropdown copied from another sheet brings its choices along; a cell's rule stays behind.
    let base = S();
    for (const y of list) {
      if (!y.f) continue;
      if (y.f.vr !== undefined && !x?.vr?.[y.f.vr]) delete y.f.vr;
      if (y.f.dd === undefined) continue;
      const found = mine ? listFor(base, mine.lists[y.f.dd] ?? []) : null;
      if (found) { base = found[0]; const tint = mine!.colors[y.f.dd]; if (tint && !base.x?.oc?.[found[1]]) { const oc = [...(base.x?.oc ?? [])]; while (oc.length <= found[1]) oc.push([]); oc[found[1]] = tint; base = { ...base, x: { ...base.x, oc } }; } y.f.dd = found[1]; } else delete y.f.dd;
      if (!base.c[`${y.r}:${y.c}`]) base = { ...base, c: { ...base.c, [`${y.r}:${y.c}`]: y.f } }; // so its list counts as used
    }
    let next = put(base, list);
    if (how !== "values" && how !== "look") {
      const land: Area = [down[0]!, right[0]!, down[high2 - 1]!, right[wide2 - 1]!], old = next.x?.g ?? [], stay = old.filter((m) => m[0] > land[2] || m[2] < land[0] || m[1] > land[3] || m[3] < land[1]);
      const made = g.flatMap((m): Area[] => (m[0] + b.r1 <= max.rows && m[3] + b.c1 < max.cols ? [[m[0] + b.r1, m[1] + b.c1, m[2] + b.r1, m[3] + b.c1]] : []));
      if (made.length || (stay.length < old.length && !single)) next = { ...grow(next, Math.min(max.rows + 1, land[2] + 1), Math.min(max.cols, land[3] + 1)), x: { ...next.x, g: [...stay, ...made] } };
    }
    emit(next);
    select({ r: b.r1, c: b.c1 }, { r: down[high2 - 1]!, c: right[wide2 - 1]! });
    if (cutOff) toast("Some of it didn’t fit in this sheet.", { error: true });
  };
  const pasteIn = (text: string, html: string, how: PasteMode) => {
    const clean = text.replace(/\r\n?/g, "\n"), mine = clip && clip.text === clean.trim() ? clip : null;
    if (mine?.cut?.owner === me.current && how === "all") {
      const { tab, box: from } = mine.cut;
      setCutAt(null);
      clip = { ...mine, cut: null };
      if (now.current.b.tabs[tab]) return relocate(tab, from, b.r1, b.c1);
    }
    if (mine) return lay(mine.rows, mine.g, how, mine);
    const p = fromClipboard(clean, how === "values" ? "" : html);
    if (p) lay(p.rows, p.g, how, null);
  };
  const paste = (e: React.ClipboardEvent) => {
    const how = valuesOnly.current ? "values" : "all";
    valuesOnly.current = false;
    if (edRef.current) return;
    e.preventDefault();
    if (edit) pasteIn(e.clipboardData.getData("text/plain"), e.clipboardData.getData("text/html"), how);
  };
  // From the menu, the browser may ask first, or say no.
  const pasteMenu = async (how: PasteMode) => {
    focus();
    try {
      const [it] = await navigator.clipboard.read(), read = async (k: string) => (it?.types.includes(k) ? (await it.getType(k)).text() : "");
      pasteIn(await read("text/plain"), await read("text/html"), how);
    } catch { if (clip) pasteIn(clip.text, "", how); else toast(`Press ${key("Ctrl+V")} to paste.`); }
  };
  const ready2copy = () => { const el = ta.current!; el.value = " "; el.select(); setTimeout(() => { if (!edRef.current) el.value = ""; }, 0); };
  const copyMenu = (how: "copy" | "cut") => { focus(); ready2copy(); document.execCommand(how); };
  const startPaint = () => { commit(); setPaint(paint ? null : picked().rows); focus(); };
  const canPrint = useCanPrint();
  const print = () => {
    commit();
    const all: Box = { r1: 0, c1: 0, r2: Math.max(0, dR - 1), c2: Math.max(0, dC - 1) }, keep = [b.r1, b.r2, b.c1, b.c2];
    Object.assign(b, all);
    const { html } = picked();
    [b.r1, b.r2, b.c1, b.c2] = keep as [number, number, number, number];
    const el = document.createElement("iframe");
    el.style.cssText = "position:fixed;width:0;height:0;border:0;visibility:hidden";
    document.body.append(el);
    const d = el.contentDocument!;
    d.title = label;
    d.head.innerHTML = "<style>body{font:10pt Arial,sans-serif;margin:0}td{border:1px solid #ccc;padding:3px 6px;vertical-align:bottom;white-space:pre-wrap}a{color:inherit}</style>";
    d.body.innerHTML = html;
    el.contentWindow!.onafterprint = () => el.remove();
    el.contentWindow!.focus();
    el.contentWindow!.print();
  };

  // ---- tabs ---------------------------------------------------------------------
  const spelled = (q: Book): Book => ({ ...q, tabs: q.tabs.map((m, i) => (m.name ? m : { ...m, name: nameOf(m, i) })) });
  const freeName = (want: string, q = now.current.b) => { const used = new Set(q.tabs.map((m, i) => nameOf(m, i).toLowerCase())); let n = want; for (let i = 2; used.has(n.toLowerCase()); i++) n = `${want.slice(0, 55)} ${i}`; return n; };
  const addTab = (made?: Sh[], at = t + 1) => {
    commit();
    const q = spelled(now.current.b);
    if (q.tabs.length + (made?.length ?? 1) > MAX_TABS) return void toast(`A sheet holds ${MAX_TABS} tabs.`, { error: true });
    let n = q.tabs.length + 1;
    while (q.tabs.some((m) => m.name!.toLowerCase() === `sheet${n}`)) n++;
    const add = made ?? [{ m: [["", "", "", ""]], c: {}, w: {}, h: {}, o: [], x: { z: [0, 0] }, name: `Sheet${n}` }];
    emitBook({ ...q, tabs: [...q.tabs.slice(0, at), ...add, ...q.tabs.slice(at)] });
    sels.current = {};
    setTabAt(at);
    setSel(HOME);
    focus();
  };
  const dropTab = (i: number) => {
    commit();
    const q = spelled(now.current.b);
    if (q.tabs.length < 2) return void toast("Keep at least one tab.");
    emitBook({ ...q, tabs: q.tabs.filter((_, j) => j !== i) });
    sels.current = {};
    setTabAt(Math.max(0, i - (i > t || i === 0 ? 0 : 1)));
    setSel(HOME);
    toast(`${q.tabs[i]!.name} was deleted. Undo brings it back.`);
    focus();
  };
  const moveTab = (i: number, d: number) => { commit(); const q = spelled(now.current.b), tabs = [...q.tabs], [m] = tabs.splice(i, 1); tabs.splice(i + d, 0, m!); emitBook({ ...q, tabs }); sels.current = {}; setTabAt(i + d); };
  const nameTab = (i: number, to: string) => {
    setNaming(null);
    const n = to.replace(/[[\]*?/\\:!]/g, "").trim().slice(0, 60);
    if (!n || n === names[i]) return;
    if (names.some((m, j) => j !== i && m.toLowerCase() === n.toLowerCase())) return void toast("Another tab has that name.", { error: true });
    emitBook(renameTab(spelled(now.current.b), i, n));
  };
  const tabMenu = (i: number): Item[] => [
    { t: "Rename", go: () => { goTab(i); setNaming(i); } }, { t: "Duplicate", go: () => addTab([{ ...spelled(now.current.b).tabs[i]!, name: freeName(`Copy of ${names[i]}`.slice(0, 58)) }], i + 1) }, { t: "Delete", off: names.length < 2, go: () => dropTab(i) }, null,
    { t: "Move Left", off: i === 0, go: () => moveTab(i, -1) }, { t: "Move Right", off: i === names.length - 1, go: () => moveTab(i, 1) },
    { t: "Change Color", sub: <Swatches label="Tab Color" none="No Color" now={book.tabs[i]?.x?.tab} pick={(hex) => { setPop(null); const m = now.current.b.tabs[i]!, y = { ...m.x, tab: hex }; if (!hex) delete y.tab; emit({ ...m, x: Object.keys(y).length ? y : undefined }, undefined, i); }} /> },
  ];
  const bringIn = async (f: File) => {
    try {
      const { readFile } = await import("./sheetFiles"), { tabs, cut } = await readFile(f, max);
      const only = now.current.b.tabs.length === 1 && !dR && !x?.ch?.length;
      if (only) { emitBook({ ...now.current.b, tabs: tabs.slice(0, MAX_TABS) }); setTabAt(0); setSel(HOME); }
      else { const q = spelled(now.current.b); addTab(tabs.map((m, i) => ({ ...m, name: freeName(m.name ?? `Sheet${i + 1}`, q) })), q.tabs.length); }
      if (cut) toast("The file was bigger than a sheet can be, so some of it was left out.", { error: true });
    } catch { toast("That file couldn’t be read. Use an Excel (.xlsx) or CSV file.", { error: true }); }
  };

  // ---- the name box: go to a cell, a range or a name, or name what's picked --------
  const goName = (text: string) => {
    const v = text.trim(), hit = Object.entries(book.nr).find(([k]) => k.toLowerCase() === v.toLowerCase()), to = areaOf(hit ? hit[1] : v, nR, nC);
    if (!v) return focus();
    if (to) {
      const i = to.tab ? names.findIndex((n) => n.toLowerCase() === to.tab!.toLowerCase()) : t;
      if (i < 0) return void toast("There’s no tab with that name.", { error: true });
      if (i !== t) goTab(i);
      setSel({ cur: { r: to.b[0], c: to.b[1] }, end: { r: to.b[2], c: to.b[3] }, more: [] });
    } else if (edit && nameOk(v)) { const q = spelled(now.current.b); emitBook({ ...q, nr: { ...q.nr, [v]: `${tabRef(nameOf(q.tabs[t]!, t))}${areaText(area(trim(b)))}` } }); toast(`These cells are now called ${v}. Use it in formulas, like =SUM(${v}).`); }
    else toast("Type a cell, like B5, or a range, like B2:D9.", { error: true });
    focus();
  };

  // ---- links, notes, dates, charts ------------------------------------------------
  const dialog = (k: Dlg["k"], i?: number) => { commit(); setDlg({ k, i } as Dlg); };
  const stamp = (time: boolean) => { const d = new Date(), h = d.getHours() % 12 || 12; type(time ? `${h}:${String(d.getMinutes()).padStart(2, "0")}:${String(d.getSeconds()).padStart(2, "0")} ${d.getHours() < 12 ? "AM" : "PM"}` : `${d.getMonth() + 1}/${d.getDate()}/${d.getFullYear()}`); };
  const addChart = () => {
    commit();
    if ((x?.ch?.length ?? 0) >= 20) return void toast("A tab holds 20 charts.", { error: true });
    const q = single ? regionOf(vals, cur.r, cur.c) : area(trim(b));
    if (!vals.some((row, r) => r >= q[0] && r <= q[2] && row.some((v, c) => c >= q[1] && c <= q[3] && v && parseNum(v) !== null))) return void toast("Pick cells with some numbers in them, then add a chart.");
    const el = scroll.current!, i = x?.ch?.length ?? 0;
    const seen = Math.max(lefts[Math.min(q[3] + 1, nC)]! + 24, el.scrollLeft), xAt = seen + 300 < el.scrollLeft + el.clientWidth ? seen : Math.max(el.scrollLeft + 40, el.scrollLeft + el.clientWidth - 560);
    setX({ ch: [...(x?.ch ?? []), { k: "col", b: q, x: Math.round(xAt), y: Math.round(el.scrollTop + tops[fr]! + 24), w: 480, h: 300 }] });
    setChartOn(i);
    setDlg({ k: "chart", i });
  };
  const setChart = (i: number, q: Chart | null) => { const list = [...(S().x?.ch ?? [])]; if (q) list[i] = q; else { list.splice(i, 1); setChartOn(-1); } setX({ ch: list.length ? list : undefined }); };

  // ---- keys -------------------------------------------------------------------
  const onKey = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    const ctrl = e.metaKey || e.ctrlKey, k = e.key.toLowerCase(), did = (fn?: () => void) => { e.preventDefault(); e.stopPropagation(); fn?.(); }, cell = edRef.current;
    const dr = k === "arrowup" ? -1 : k === "arrowdown" ? 1 : 0, dc = k === "arrowleft" ? -1 : k === "arrowright" ? 1 : 0, arrow = !!(dr || dc);
    if (k === "escape") {
      if (cell) return did(() => { cancel(); focus(); });
      if (paint) return did(() => setPaint(null));
      if (cutAt) { if (clip?.cut) clip = { ...clip, cut: null }; return did(() => setCutAt(null)); }
      if (full && single) return did(() => setFull(false));
      leave.current = true;
      setSel({ cur, end: cur, more: [] });
      setHold(null);
      return;
    }
    if (cell && offers.length) {
      if (k === "tab" || (k === "enter" && pickAt > 0)) return did(() => accept(offers[Math.max(0, pickAt - 1)]!));
      if (dr && !ctrl && !e.shiftKey) return did(() => setPickAt((pickAt + dr + offers.length + 1) % (offers.length + 1)));
    }
    if (k === "tab") {
      if (leave.current) return void (leave.current = false);
      if (cell) commit();
      if (onTab(e.shiftKey)) did(focus);
      return;
    }
    leave.current = false;
    if (ctrl && k === "/") return did(() => dialog("keys"));
    if (ctrl && k === "f" && !e.altKey) return did(() => openFind(e.shiftKey));
    if (edit && ((e.ctrlKey && k === "h") || (ctrl && e.shiftKey && k === "h"))) return did(() => openFind(true));
    if (ctrl && e.shiftKey && (k === "pagedown" || k === "pageup")) return did(() => goTab((t + (k === "pagedown" ? 1 : -1) + names.length) % names.length));
    if (cell) {
      if (k === "enter" && (e.altKey || (ctrl && e.shiftKey)) && cell.mode !== "bar") { const el = ta.current!; return did(() => { const at = el.selectionStart; caretTo.current = at + 1; type(`${cell.text.slice(0, at)}\n${cell.text.slice(el.selectionEnd)}`); }); }
      if (k === "enter") return did(() => { commit(ctrl); if (!ctrl) onEnter(e.shiftKey); focus(); });
      if (k === "f2") return did(() => setEd({ ...cell, mode: cell.mode === "type" ? "edit" : "type", point: null }));
      if (k === "f4") return did(() => {
        // $ in all the ways it can go: A1, $A$1, A$1, $A1.
        const at = box()?.selectionStart ?? cell.text.length;
        let to = at;
        const next = eachRef(cell.text, (q, i, len) => {
          const old = cell.text.slice(i, i + len);
          if (at < i || at > i + len) return old;
          const go = (d: typeof q.a) => { const w = `${d.dc}${d.dr}`, [a, z] = w === "" ? ["$", "$"] : w === "$$" ? ["", "$"] : d.dr ? ["$", ""] : ["", ""]; return `${d.c >= 0 ? (d.r < 0 && w === "$$" ? "" : a) + colName(d.c) : ""}${d.r >= 0 ? `${z}${d.r + 1}` : ""}`; };
          const word2 = `${q.p}${go(q.a)}${q.z ? `:${go(q.z)}` : ""}`;
          to = i + word2.length;
          return word2;
        });
        caretTo.current = to;
        setCaret(to);
        setEd({ ...cell, text: next, point: null });
      });
      // The browser's own Home and End would scroll the sheet on a Mac.
      if ((k === "home" || k === "end") && !ctrl) return did(() => { const el = box()!, at = k === "home" ? el.selectionStart ?? 0 : el.selectionEnd ?? 0, to = k === "home" ? cell.text.lastIndexOf("\n", at - 1) + 1 : (cell.text.indexOf("\n", at) + 1 || cell.text.length + 1) - 1; if (e.shiftKey) el.setSelectionRange(k === "home" ? to : el.selectionStart ?? 0, k === "home" ? el.selectionEnd ?? to : to); else el.setSelectionRange(to, to); if (cell.pre !== undefined) setEd({ ...cell, pre: undefined }); setCaret(to); });
      if (arrow && cell.mode === "type" && isFormula(`${cell.text} `) && canPoint() && !e.altKey) return did(() => { const p = cell.point, from = p ? p.to : cell.tab === t ? cell.at : cur, to = stepFrom(from, dr, dc, ctrl); point(e.shiftKey && p ? p.from : to, to); });
      if (cell.mode === "type" && !isFormula(cell.text) && arrow && !e.shiftKey && !ctrl) return did(() => { commit(); move(dr, dc); });
      if (ctrl && !e.shiftKey && (k === "b" || k === "i" || k === "u")) return did(() => toggle(k));
      return;
    }
    if (edit && e.altKey && !e.shiftKey && !ctrl && dr && allCols && !allRows) return did(() => moveTo("r", b.r1, b.r2 - b.r1 + 1, dr < 0 ? b.r1 - 1 : b.r2 + 2));
    if (edit && e.altKey && !e.shiftKey && !ctrl && dc && allRows && !allCols) return did(() => moveTo("c", b.c1, b.c2 - b.c1 + 1, dc < 0 ? b.c1 - 1 : b.c2 + 2));
    if (arrow && !(edit && e.altKey && dr > 0 && listOf(cur.r, cur.c))) return did(() => move(dr, dc, e.shiftKey, ctrl));
    const link = linkIn(raw(), vals[cur.r]?.[cur.c] ?? "", s.c[`${cur.r}:${cur.c}`]);
    if (k === "enter" && e.altKey && link) return did(() => void window.open(link, "_blank", "noopener,noreferrer"));
    if (edit && !e.shiftKey && !ctrl && listOf(cur.r, cur.c) && single && (k === "enter" || (e.altKey && dr > 0))) return did(() => openList(cur));
    if (k === "enter") return did(() => (edit && single && !held && !e.shiftKey && !ctrl && !fmtAt(cur.r, cur.c).cb ? start(raw(), "edit") : onEnter(e.shiftKey)));
    if (k === "home") return did(() => { const to = ctrl ? { r: visible.find((r) => r >= fr) ?? 0, c: cols.find((c) => c >= fc) ?? 0 } : { r: cur.r, c: cols[0] ?? 0 }; if (e.shiftKey) setSel({ cur, end: to, more }); else select(ctrl ? { r: visible[0] ?? 0, c: cols[0] ?? 0 } : to); });
    if (k === "end") return did(() => { const to = ctrl ? { r: Math.max(0, dR - 1), c: Math.max(0, dC - 1) } : { r: cur.r, c: Math.max(0, dC - 1) }; if (e.shiftKey) setSel({ cur, end: to, more }); else select(to); });
    if (k === "pagedown" || k === "pageup") return did(() => { const n = Math.max(1, Math.floor((vp.h - HH - tops[fr]!) / RH) - 1), d = k === "pagedown" ? n : -n, to = { r: nextIn(visible, (e.shiftKey ? end : cur).r, d), c: (e.shiftKey ? end : cur).c }; if (e.shiftKey) setSel({ cur, end: to, more }); else select(to); });
    if (ctrl && k === "a") return did(() => { const q = dR && vals[cur.r]?.[cur.c] ? regionOf(vals, cur.r, cur.c) : null, region = q && (q[0] < q[2] || q[1] < q[3]) && String(q) !== String(area(b)) ? q : null; if (region) setSel({ cur, end: { r: region[2], c: region[3] }, more: [] }), setHold({ b: { r1: region[0], c1: region[1], r2: region[2], c2: region[3] }, cur }); else select({ r: 0, c: 0 }, { r: nR - 1, c: nC - 1 }); });
    if (k === " " && (ctrl || e.shiftKey)) return did(() => setSel({ cur: ctrl && e.shiftKey ? { r: 0, c: 0 } : ctrl ? { r: 0, c: b.c1 } : { r: b.r1, c: 0 }, end: ctrl && e.shiftKey ? { r: nR - 1, c: nC - 1 } : ctrl ? { r: nR - 1, c: b.c2 } : { r: b.r2, c: nC - 1 }, more }));
    if (ctrl && !e.shiftKey && (k === "c" || k === "x")) return ready2copy(); // something has to be picked for the browser to copy
    if (ctrl && (k === "`" || e.code === "Backquote")) return did(() => setFormulas(!formulas));
    if (ctrl && k === "backspace") return did(() => { looked.current = ""; tick((n) => n + 1); });
    if (!edit) return;
    if (k === "f2") return did(() => (e.shiftKey ? dialog("note") : start(raw(), "edit")));
    if (k === "f11" && e.shiftKey) return did(() => addTab());
    if (k === "delete" || k === "backspace") return did(clear);
    if (k === " " && !ctrl && tick1(cellsIn())) return did();
    if (e.altKey && !ctrl && (e.code === "Equal" || k === "=")) return did(() => total("SUM"));
    if (e.altKey && e.shiftKey && !ctrl) { const how = ({ Digit1: "t", Digit2: "r", Digit3: "b", Digit4: "l", Digit6: "none", Digit7: "outer" } as Record<string, string>)[e.code]; if (how) return did(() => borders(how)); if (e.code === "Digit5") return did(() => setFmt((f) => ({ ...f, s: f.s ? undefined : 1 }))); }
    if (!ctrl) return;
    if (e.altKey && (e.code === "Equal" || e.code === "Minus")) return did(() => (e.code === "Equal" ? (allRows && !allCols ? addCols(false) : addRows(false)) : allRows && !allCols ? dropCols() : dropRows()));
    if (e.code === "Semicolon") return did(() => stamp(e.shiftKey));
    if (k === "v" && e.shiftKey) { valuesOnly.current = true; setTimeout(() => { valuesOnly.current = false; }, 400); return; }
    if (k === "z") return did(e.shiftKey ? doRedo : doUndo);
    if (k === "y") return did(doRedo);
    if (k === "k") return did(() => dialog("link"));
    if (e.shiftKey && k === "x") return did(() => toggle("s"));
    if (e.shiftKey && (k === "e" || k === "l" || k === "r")) return did(() => setFmt((f) => ({ ...f, al: k === "e" ? "c" : (k as "l" | "r") })));
    const nf = e.shiftKey ? ({ Digit1: "n", Digit2: "t", Digit3: "d", Digit4: "u", Digit5: "p", Digit6: "s" } as Record<string, CellFmt["nf"]>)[e.code] : undefined;
    if (nf) return did(() => setFmt((f) => ({ ...f, nf, np: undefined })));
    if (k === "b" || k === "i" || k === "u") return did(() => toggle(k));
    if (k === "\\") return did(plain);
    if (k === "d") return did(() => fill(true));
    if (k === "r" && !e.shiftKey) return did(() => fill(false));
  };

  // ---- mouse and touch --------------------------------------------------------
  const hit = (el: EventTarget | Element | null): At | null => { const k = (el as Element | null)?.closest?.<HTMLElement>("[data-k]")?.dataset.k; if (!k) return null; const [r, c] = k.split(":").map(Number) as [number, number]; return { r, c }; };
  const onDown = (e: React.MouseEvent) => {
    const el = e.target as HTMLElement;
    if (el === ta.current || el.closest("[data-keep]")) return;
    const un = el.closest<HTMLElement>("[data-un]")?.dataset.un;
    if (un) { e.preventDefault(); const [axis, from, n] = un.split(":"); return showLines(axis as "r", +from!, +n!); }
    if (el.closest("[data-rr],[data-rc]")) return e.preventDefault();
    const ch = el.closest<HTMLElement>("[data-col]"), rh = el.closest<HTMLElement>("[data-row]"), at = hit(el);
    if (!at && !ch && !rh && !el.closest("[data-all]")) return;
    e.preventDefault();
    setChartOn(-1);
    tabFrom.current = null;
    if (at && edit && e.button === 0 && !edRef.current && el.closest("[data-chk]")) { select(at); focus(); tick1([at]); return; }
    if (at && edit && e.button === 0 && !edRef.current && el.closest("[data-dd]")) { select(at); focus(); openList(at); return; }
    // Whole rows or columns already picked: hold their number or letter and drag to move them.
    if (edit && !touch.current && e.button === 0 && !e.shiftKey && !e.metaKey && !e.ctrlKey && on && !edRef.current && !more.length) {
      const c = ch && allRows && !allCols ? Number(ch.dataset.col) : -1, r = rh && allCols && !allRows ? Number(rh.dataset.row) : -1;
      if (c >= b.c1 && c <= b.c2) return dragLine("c", c);
      if (r >= b.r1 && r <= b.r2) return dragLine("r", r);
    }
    if (e.button === 2 && blocks.some((q) => (ch && high(q) && +ch.dataset.col! >= q.c1 && +ch.dataset.col! <= q.c2) || (rh && wide(q) && +rh.dataset.row! >= q.r1 && +rh.dataset.row! <= q.r2) || (at && at.r >= q.r1 && at.r <= q.r2 && at.c >= q.c1 && at.c <= q.c2))) return;
    const lines = ch ? "c" : rh ? "r" : undefined, first: At = at ?? { r: rh ? +rh.dataset.row! : 0, c: ch ? +ch.dataset.col! : 0 };
    if (e.button === 0 && canPoint()) {
      const from = e.shiftKey && edRef.current!.point ? edRef.current!.point.from : first;
      point(from, first, lines);
      if (!touch.current) track((px, py) => { const q = under(px, py); if (edRef.current?.point) point(from, q, lines); }, () => box()?.focus({ preventScroll: true }));
      return;
    }
    const again = touch.current && on && at && at.r === cur.r && at.c === cur.c && !ed && single;
    commit();
    const far = (q: At): At => ({ r: ch ? nR - 1 : q.r, c: rh ? nC - 1 : q.c }), all = !at && !ch && !rh;
    if (all) select({ r: 0, c: 0 }, { r: nR - 1, c: nC - 1 });
    else {
      const add = (e.metaKey || (e.ctrlKey && e.button === 0)) && on ? [...more, { ...b }] : [];
      const from: Sel = e.shiftKey ? { cur: ch ? { r: 0, c: cur.c } : rh ? { r: cur.r, c: 0 } : cur, end: far(first), more } : { cur: anchor(first), end: far(first), more: add };
      setHold(null);
      setSel(from);
      if (!touch.current && e.button === 0) track((px, py) => setSel({ ...from, end: far(under(px, py)) }), () => { if (painting.current) painting.current(); });
    }
    focus();
    if (again && edit) start(raw(at.r, at.c), "edit");
  };
  // Paint format goes on whatever is picked next.
  const painting = useRef<(() => void) | null>(null);
  painting.current = paint ? () => { setPaint(null); lay(paint, [], "look", { text: "", rows: paint, g: [], lists: s.o ?? [], colors: x?.oc ?? [], cut: null }); } : null;
  const resize = (e: React.PointerEvent, axis: "w" | "h", i: number) => {
    e.preventDefault();
    e.stopPropagation();
    const el = e.target as HTMLElement, from = axis === "w" ? e.clientX : e.clientY, was = axis === "w" ? widths[i]! : tops[i + 1]! - tops[i]!;
    el.setPointerCapture(e.pointerId);
    let px = was;
    el.onpointermove = (m) => { px = Math.round(Math.max(axis === "w" ? 24 : 18, Math.min(axis === "w" ? 1000 : 600, was + (axis === "w" ? m.clientX : m.clientY) - from))); setSize({ axis, i, px }); };
    el.onpointerup = el.onpointercancel = () => {
      el.onpointermove = el.onpointerup = el.onpointercancel = null;
      setSize(null);
      if (px === was) return;
      // Every picked column or row gets the same size.
      const list = axis === "w" && allRows && !allCols && i >= b.c1 && i <= b.c2 ? cols.filter((c) => c >= b.c1 && c <= b.c2) : axis === "h" && allCols && !allRows && i >= b.r1 && i <= b.r2 ? inBox() : [i];
      const last = Math.max(...list), g = grow(S(), axis === "h" ? last + 1 : 1, axis === "w" ? last + 1 : 1);
      emit({ ...g, [axis]: { ...g[axis], ...Object.fromEntries(list.map((n) => [n, px])) } });
    };
  };
  const autofit = (list: number[]) => {
    commit();
    const g = grow(S(), 1, Math.max(...list) + 1);
    emit({ ...g, w: { ...g.w, ...Object.fromEntries(list.map((c) => { let w = 0; vals.forEach((row, r) => { if (row[c] && !mergeAt(r, c)) { const f = s.c[`${r}:${c}`]; w = Math.max(w, textWidth(show(row[c]!, f), r === 0 && !x?.z ? { ...f, b: 1 } : f) + (f?.dd !== undefined ? 48 : fl && r === fl.r ? 42 : 16)); } }); return [c, w ? Math.round(Math.max(36, Math.min(600, w))) : W]; })) } });
  };
  const autorow = (list: number[]) => { commit(); const h = { ...S().h }; for (const r of list) delete h[r]; emit({ ...S(), h }); };
  // Phones: the round corner of the picked cells drags to pick more.
  const onKnob = (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.pointerType === "mouse") return void (edit && e.button === 0 && dragFill());
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    el.onpointermove = (m) => setSel({ cur, end: under(m.clientX, m.clientY), more });
    el.onpointerup = el.onpointercancel = () => { el.onpointermove = el.onpointerup = el.onpointercancel = null; };
  };
  const onClick = (e: React.MouseEvent) => { const c = (e.target as Element).closest<HTMLElement>("[data-fb]"); if (c) { const q = c.getBoundingClientRect(); setPop({ kind: "fl", x: q.right - 246, y: q.bottom + 4, col: +c.dataset.fb! }); } };

  // ---- the toolbar and the menus ------------------------------------------------
  const f = s.c[`${cur.r}:${cur.c}`] ?? {}, here = vals[cur.r]?.[cur.c] ?? "";
  const nums = useMemo(() => {
    if (blocks.length === 1 && single) return null;
    const xs: number[] = [], seen = new Set<number>();
    let count = 0;
    for (const r of visible) { if (r >= vals.length) break; for (const q of blocks) if (r >= q.r1 && r <= q.r2) for (let c = q.c1; c <= Math.min(q.c2, C - 1); c++) { const v = vals[r]?.[c], k = r * 100 + c; if (!v || seen.has(k)) continue; seen.add(k); count++; const n = parseNum(v); if (n !== null) xs.push(n); } }
    return { count, n: xs.length, sum: xs.reduce((p, v) => p + v, 0), lo: xs.reduce((p, v) => Math.min(p, v), Infinity), hi: xs.reduce((p, v) => Math.max(p, v), -Infinity) };
  }, [vals, visible, C, JSON.stringify(blocks), single]); // eslint-disable-line react-hooks/exhaustive-deps
  const say = (n: number) => Number(n.toPrecision(10)).toLocaleString("en-US", { maximumFractionDigits: 4 });
  const open = (kind: string, el: HTMLElement) => { const r = el.getBoundingClientRect(); setPop(pop?.kind === kind ? null : { kind, x: r.left, y: r.bottom + 4 }); };
  const shut = () => setPop(null);
  const dec = (d: number) => setFmt((q, { r, c }) => { const own = q.nf && !"dtzhxk".includes(q.nf) ? q.nf : "n", now2 = q.nf ? decimalsOf(q) : Math.min(10, /\.(\d+)/.exec(vals[r]?.[c] ?? "")?.[1]?.length ?? 0); return { ...q, nf: own, np: undefined, d: Math.max(0, Math.min(10, now2 + d)) }; });
  const sec = (n: number) => `${n} ${n === 1 ? "Row" : "Rows"}`, sco = (n: number) => `${n} ${n === 1 ? "Column" : "Columns"}`;
  const nr = b.r2 - b.r1 + 1, nc = b.c2 - b.c1 + 1, hiddenR = (x?.hr ?? []).filter((r) => r >= b.r1 - 1 && r <= b.r2 + 1), hiddenC = (x?.hc ?? []).filter((c) => c >= b.c1 - 1 && c <= b.c2 + 1);
  const insertItems: Item[] = [
    !allRows && { t: `Insert ${sec(nr)} Above`, go: () => addRows(false) }, !allRows && { t: `Insert ${sec(nr)} Below`, go: () => addRows(true) },
    !allCols && { t: `Insert ${sco(nc)} Left`, go: () => addCols(false) }, !allCols && { t: `Insert ${sco(nc)} Right`, go: () => addCols(true) },
  ];
  const lineItems: Item[] = [
    ...insertItems, null,
    !allRows && b.r1 > 0 && { t: nr === 1 ? "Move Row Up" : "Move Rows Up", go: () => moveTo("r", b.r1, nr, b.r1 - 1), k: allCols ? "Alt+↑" : undefined },
    !allRows && b.r2 < R - 1 && { t: nr === 1 ? "Move Row Down" : "Move Rows Down", go: () => moveTo("r", b.r1, nr, b.r2 + 2), k: allCols ? "Alt+↓" : undefined },
    !allCols && b.c1 > 0 && { t: nc === 1 ? "Move Column Left" : "Move Columns Left", go: () => moveTo("c", b.c1, nc, b.c1 - 1), k: allRows ? "Alt+←" : undefined },
    !allCols && b.c2 < C - 1 && { t: nc === 1 ? "Move Column Right" : "Move Columns Right", go: () => moveTo("c", b.c1, nc, b.c2 + 2), k: allRows ? "Alt+→" : undefined },
    null,
    !allRows && { t: `Delete ${sec(nr)}`, go: dropRows }, !allCols && { t: `Delete ${sco(nc)}`, go: dropCols }, null,
    !allRows && { t: nr === 1 ? "Hide Row" : "Hide Rows", go: () => hideLines("r") }, !allCols && { t: nc === 1 ? "Hide Column" : "Hide Columns", go: () => hideLines("c") },
    hiddenR.length > 0 && { t: "Show Hidden Rows", go: () => showLines("r", hiddenR[0]!, hiddenR[hiddenR.length - 1]! - hiddenR[0]! + 1) }, hiddenC.length > 0 && { t: "Show Hidden Columns", go: () => showLines("c", hiddenC[0]!, hiddenC[hiddenC.length - 1]! - hiddenC[0]! + 1) },
    null,
    allRows && !allCols && { t: "Fit to Words", go: () => autofit(cols.filter((c) => c >= b.c1 && c <= b.c2)) }, allCols && !allRows && { t: "Fit to Words", go: () => autorow(inBox()) },
  ];
  const pasteItems: Item[] = [{ t: "Values Only", k: "Ctrl+Shift+V", go: () => void pasteMenu("values") }, { t: "Format Only", go: () => void pasteMenu("look") }, { t: "Rows and Columns Swapped", go: () => void pasteMenu("flip") }];
  const clipItems: Item[] = [{ t: "Cut", k: "Ctrl+X", go: () => copyMenu("cut") }, { t: "Copy", k: "Ctrl+C", go: () => copyMenu("copy") }, { t: "Paste", k: "Ctrl+V", go: () => void pasteMenu("all") }, { t: "Paste Special", sub: pasteItems }];
  const sortItems: Item[] = [{ t: `Sort by Column ${colName(cur.c)}, A to Z`, go: () => sort(false) }, { t: `Sort by Column ${colName(cur.c)}, Z to A`, go: () => sort(true) }, { t: "Sort by Several Columns", go: () => dialog("sort") }];
  const nfItems: Item[] = [...FORMATS.map(([name, id, like]): Item => ({ t: name, k: like, on: (f.nf ?? "") === id ? true : undefined, go: () => setFmt((q) => ({ ...q, nf: id || undefined, d: undefined, np: undefined })) })), null, { t: "Custom Format", on: f.nf === "k" ? true : undefined, go: () => dialog("format") }];
  const mergeItems: Item[] = [{ t: "Merge All", go: () => merge("all") }, { t: "Merge Across", go: () => merge("rows") }, { t: "Merge Down", go: () => merge("cols") }, { t: "Unmerge", go: () => merge("none") }];
  const alItems: Item[] = [{ t: "Left", k: "Ctrl+Shift+L", go: () => setFmt((q) => ({ ...q, al: "l" })) }, { t: "Center", k: "Ctrl+Shift+E", go: () => setFmt((q) => ({ ...q, al: "c" })) }, { t: "Right", k: "Ctrl+Shift+R", go: () => setFmt((q) => ({ ...q, al: "r" })) }];
  const vaItems: Item[] = (["t", "m", "b"] as const).map((va, i) => ({ t: ["Top", "Middle", "Bottom"][i]!, on: f.va === va ? true : undefined, go: () => setFmt((q) => ({ ...q, va })) }));
  const wrapItems: Item[] = [{ t: "Overflow", on: !f.w && !f.cl ? true : undefined, go: () => setFmt((q) => ({ ...q, w: undefined, cl: undefined })) }, { t: "Wrap", on: f.w ? true : undefined, go: () => setFmt((q) => ({ ...q, w: 1, cl: undefined })) }, { t: "Clip", on: f.cl ? true : undefined, go: () => setFmt((q) => ({ ...q, w: undefined, cl: 1 })) }];
  const fontItems: Item[] = [{ t: "Default", on: !f.ff ? true : undefined, go: () => setFmt((q) => ({ ...q, ff: undefined })) }, ...Object.entries(FONTS).map(([id, [name, css]]): Item => ({ t: name, style: { fontFamily: css }, on: f.ff === id ? true : undefined, go: () => setFmt((q) => ({ ...q, ff: id })) }))];
  const setSizeOf = (n: number) => setFmt((q) => ({ ...q, fs: n === SIZE ? undefined : Math.max(6, Math.min(72, Math.round(n))) }));
  const fxItems: Item[] = [{ t: "Sum", k: "Alt+=", go: () => total("SUM") }, { t: "Average", go: () => total("AVERAGE") }, { t: "Count", go: () => total("COUNT") }, { t: "Largest", go: () => total("MAX") }, { t: "Smallest", go: () => total("MIN") }, null, { t: "All Functions", go: () => dialog("functions") }];
  const nameNow = names[t]!;
  const menus: [string, Item[]][] = !edit ? [] : [
    ["Edit", [{ t: "Undo", k: "Ctrl+Z", off: !undo.current.length, go: doUndo }, { t: "Redo", k: "Ctrl+Y", off: !redo.current.length, go: doRedo }, null, ...clipItems, null, { t: "Clear Cells", k: "Delete", go: clear }, !allRows && { t: `Delete ${sec(nr)}`, go: dropRows }, !allCols && { t: `Delete ${sco(nc)}`, go: dropCols }, null, { t: "Find and Replace", k: "Ctrl+Shift+H", go: () => openFind(true) }]],
    ["View", [
      { t: "Freeze", sub: [{ t: "No Rows", on: zr === 0 ? true : undefined, go: () => freeze(0, zc) }, { t: "1 Row", on: zr === 1 ? true : undefined, go: () => freeze(1, zc) }, { t: "2 Rows", on: zr === 2 ? true : undefined, go: () => freeze(2, zc) }, b.r2 > 1 && b.r2 < 50 && !allRows && { t: `Up to Row ${b.r2 + 1}`, go: () => freeze(b.r2 + 1, zc) }, null, { t: "No Columns", on: zc === 0 ? true : undefined, go: () => freeze(zr, 0) }, { t: "1 Column", on: zc === 1 ? true : undefined, go: () => freeze(zr, 1) }, { t: "2 Columns", on: zc === 2 ? true : undefined, go: () => freeze(zr, 2) }, b.c2 > 1 && b.c2 < 20 && !allCols && { t: `Up to Column ${colName(b.c2)}`, go: () => freeze(zr, b.c2 + 1) }] },
      { t: "Gridlines", on: x?.gl !== 0, go: () => { commit(); setX({ gl: x?.gl === 0 ? undefined : 0 }); } }, { t: "Show Formulas", k: undefined, on: formulas, go: () => setFormulas(!formulas) }, null,
      !!x?.hr?.length && { t: "Show All Hidden Rows", go: () => showLines("r", 0, 9999) }, !!x?.hc?.length && { t: "Show All Hidden Columns", go: () => showLines("c", 0, 99) }, { t: "Full Screen", on: full, go: () => setFull(!full) }, ...(canPrint ? [null, { t: "Print This Tab", go: print }] : [])]],
    ["Insert", [...insertItems, null, { t: "New Tab", k: "Shift+F11", go: () => addTab() }, { t: "Excel or CSV File", go: () => file.current?.click() }, null, { t: "Chart", go: addChart }, { t: "Pivot Table", go: () => dialog("pivot") }, { t: "Function", sub: fxItems }, null, { t: "Link", k: "Ctrl+K", go: () => dialog("link") }, { t: "Note", k: "Shift+F2", go: () => dialog("note") }, { t: "Checkbox", go: boxes }, { t: "Dropdown", go: () => dialog("list") }, null, { t: "Today’s Date", k: "Ctrl+;", go: () => { stamp(false); commit(); focus(); } }]],
    ["Format", [{ t: "Number", sub: nfItems }, { t: "Text", sub: [{ t: "Bold", k: "Ctrl+B", go: () => toggle("b") }, { t: "Italic", k: "Ctrl+I", go: () => toggle("i") }, { t: "Underline", k: "Ctrl+U", go: () => toggle("u") }, { t: "Strikethrough", k: "Ctrl+Shift+X", go: () => toggle("s") }] }, { t: "Font", sub: fontItems }, { t: "Alignment", sub: [...alItems, null, ...vaItems] }, { t: "Wrapping", sub: wrapItems }, { t: "Merge Cells", sub: mergeItems }, null, { t: "Conditional Formatting", go: () => dialog("rules") }, { t: "Alternating Colors", go: () => dialog("bands") }, null, { t: "Clear Formatting", k: "Ctrl+\\", go: plain }]],
    ["Data", [...sortItems, null, { t: fl ? "Remove Filter" : "Create a Filter", go: toggleFilter }, null, { t: "Data Validation", go: () => dialog("checks") }, { t: "Named Ranges", go: () => dialog("names") }, { t: "Pivot Table", go: () => dialog("pivot") }, null, { t: "Split Text to Columns", go: () => dialog("split") }, { t: "Remove Duplicates", go: () => dialog("same") }, { t: "Trim Spaces", go: () => { commit(); const list = cellsIn().flatMap((q) => { const y = raw(q.r, q.c), z = y.replace(/[ \t\u00a0]+/g, " ").trim(); return isFormula(y) || y === z ? [] : [{ ...q, t: z }]; }); if (list.length) emit(put(S(), list)); toast(list.length ? `Trimmed ${list.length} cell${list.length === 1 ? "" : "s"}.` : "There were no extra spaces."); } }]],
    ["Help", [{ t: "Functions", go: () => dialog("functions") }, { t: "Keyboard Shortcuts", k: "Ctrl+/", go: () => dialog("keys") }]],
  ];
  const alignIs = f.al ?? alignOf(here, f), looks = useMemo(() => (x?.cf?.length ? ruleLooks(t, live.b, live.w) : NONE), [x?.cf, live, t]);
  // The cells a formula being typed reads, each in its own color.
  const reads: { box: Box; color: string }[] = [];
  if (ed && isFormula(ed.text)) eachRef(ed.text, (q) => {
    const z = q.z ?? q.a;
    if (reads.length < 30 && (q.p ? tabName(q.p).toLowerCase() === nameNow.toLowerCase() : ed.tab === t)) { const n = boxOf(inside({ r: q.a.r < 0 ? 0 : q.a.r, c: q.a.c < 0 ? 0 : q.a.c }), inside({ r: z.r < 0 ? nR - 1 : z.r, c: z.c < 0 ? nC - 1 : z.c })); reads.push({ box: n, color: REFS[reads.length % REFS.length]! }); }
    return "";
  });
  const linkHere = !ed && on && single ? linkIn(raw(), here, f) : null;
  const ctl: Ctl = { b: book, w: live.w, t, s, v: vals, box: area(trim(b)), whole: allRows, cur, max, R: dR, C: dC, names, emit: (q) => emit(q), emitBook: (q) => emitBook(q), addTab: (q) => addTab([q]), put, setX, setFmt, setChart, lister: targets, fmtAt, sortNow, type: (q) => { start("", "edit"); type(q); caretTo.current = q.length; setCaret(q.length); }, freeName, spelled, close: () => { setDlg(null); requestAnimationFrame(() => { if (!edRef.current || edRef.current.mode !== "bar") focus(); }); } };
  const count = useCallback((r: number) => { let n = 0; for (let i = r + 1; i < nR && (x?.hr ?? []).includes(i); i++) n++; return n; }, [x?.hr, nR]);
  const selOf = (r: number) => { let out = ""; if (on) for (const q of blocks) if (r >= q.r1 && r <= q.r2) out += `${out ? "," : ""}${q.c1}-${q.c2}`; return out; };
  const row = (r: number, top: number | null) => (
    <Row key={r} r={r} s={s} cells={vals[r]} raw={s.m[r]} fmts={s.c} looks={looks} vals={vals} cover={cover} cols={cols} widths={widths} lefts={stickL} fc={fc} h={tops[r + 1]! - tops[r]!} fixed={s.h[r] !== undefined || (size?.axis === "h" && size.i === r)} top={top} edge={top !== null && r === rows.top[rows.top.length - 1]}
      sel={selOf(r)} at={on && r === cur.r ? cur.c : -1} hit={hitSet?.get(r) ?? ""} filter={fl && r === fl.r ? Array.from({ length: nC }, (_, c) => (c < fl.c1 || c > fl.c2 || (!edit && !fl.h?.[c]) ? " " : fl.h?.[c] ? "1" : "0")).join("") : ""} grab={edit && allCols && !allRows && !more.length} edit={edit} ready={ready} formulas={formulas} under={count(r)} lists={s.o} x={x} />
  );

  if (!edit && !C && book.tabs.length === 1) return <p className="sh-empty">This sheet is empty.</p>;
  return (
    <div
      data-nocount=""
      className={`sh${edit ? "" : " ro"}${full ? " full" : ""}${x?.gl === 0 ? " nogl" : ""}${paint ? " paint" : ""}`}
      ref={wrap}
      onPointerDownCapture={(e) => { touch.current = e.pointerType === "touch" || e.pointerType === "pen"; }}
      onBlur={(e) => { if (edRef.current && !reopen.current && !wrap.current?.contains(e.relatedTarget as Node | null) && !(e.relatedTarget as Element | null)?.closest?.(".sh-pop, .modal-scrim")) commit(); }}
    >
      {edit && (
        <PopCtx.Provider value={{ kind: pop?.kind ?? "", open }}>
          <div className="sh-menus" role="menubar" aria-label="Sheet Menus">
            {menus.map(([name]) => <button key={name} type="button" role="menuitem" aria-haspopup="menu" aria-expanded={pop?.kind === `m:${name}`} data-pop={`m:${name}`} onMouseDown={(e) => e.preventDefault()} onPointerEnter={(e) => { if (pop?.kind.startsWith("m:") && pop.kind !== `m:${name}` && e.pointerType === "mouse") open(`m:${name}`, e.currentTarget); }} onClick={(e) => { commit(); open(`m:${name}`, e.currentTarget); }}>{name}</button>)}
          </div>
          <div className="sh-bar" role="toolbar" aria-label="Sheet Tools">
            <Btn label="Undo" keys="Ctrl+Z" off={!undo.current.length && !ed} go={doUndo}><I d="M8 7H15a5 5 0 010 10H9M8 7l4-4M8 7l4 4" /></Btn>
            <Btn label="Redo" keys="Ctrl+Y" off={!redo.current.length} go={doRedo}><I d="M16 7H9a5 5 0 000 10h6M16 7l-4-4M16 7l-4 4" /></Btn>
            <Btn label="Paint Format" on={!!paint} go={startPaint}><I d="M5 4h12v5H5zM17 6h3v6h-8v3M10 15h4v6h-4z" /></Btn>
            <i />
            <Btn label="Currency" on={f.nf === "u"} go={() => setFmt((q) => ({ ...q, nf: "u", np: undefined, d: undefined }))}><span className="sh-tx">$</span></Btn>
            <Btn label="Percent" on={f.nf === "p"} go={() => setFmt((q) => ({ ...q, nf: "p", np: undefined, d: undefined }))}><span className="sh-tx">%</span></Btn>
            <Btn label="Fewer Decimals" go={() => dec(-1)}><span className="sh-tx">.0</span></Btn>
            <Btn label="More Decimals" go={() => dec(1)}><span className="sh-tx">.00</span></Btn>
            <Btn label="Number Format" pop="nf"><span className="sh-tx sh-nfn">{FORMATS.find(([, id]) => id === (f.nf ?? ""))?.[0] ?? "Custom"}</span></Btn>
            <i />
            <Btn label="Font" pop="ff"><span className="sh-tx sh-ffn">{f.ff ? FONTS[f.ff]![0] : "Default"}</span></Btn>
            <span className="sh-size">
              <Btn label="Smaller" go={() => setSizeOf((f.fs ?? SIZE) - 1)}>−</Btn>
              <input key={`${cur.r}:${cur.c}:${f.fs}`} type="text" inputMode="numeric" aria-label="Font Size" title="Font Size" defaultValue={f.fs ?? SIZE} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); const n = Number(e.currentTarget.value); if (n) setSizeOf(n); else focus(); } }} />
              <Btn label="Larger" go={() => setSizeOf((f.fs ?? SIZE) + 1)}>+</Btn>
            </span>
            <i />
            <Btn label="Bold" keys="Ctrl+B" on={!!f.b || (cur.r === 0 && !x?.z)} go={() => toggle("b")}><b>B</b></Btn>
            <Btn label="Italic" keys="Ctrl+I" on={!!f.i} go={() => toggle("i")}><em>I</em></Btn>
            <Btn label="Underline" keys="Ctrl+U" on={!!f.u} go={() => toggle("u")}><u>U</u></Btn>
            <Btn label="Strikethrough" keys="Ctrl+Shift+X" on={!!f.s} go={() => toggle("s")}><s>S</s></Btn>
            <Btn label="Text Color" pop="tc"><span className="sh-a" style={{ borderColor: inkOf(f) ?? "currentColor" }}>A</span></Btn>
            <Btn label="Fill Color" pop="bg"><span className="sh-fill" style={{ background: fillOf(f) }} /></Btn>
            <Btn label="Borders" pop="bd"><I d="M4 4h16v16H4zM12 4v16M4 12h16" /></Btn>
            <Btn label="Merge Cells" pop="mg"><I d="M4 5h16v14H4zM7 12h4M9 10l2 2-2 2M17 12h-4M15 10l-2 2 2 2" /></Btn>
            <i />
            <Btn label="Align" pop="al"><I d={alignIs === "r" ? "M4 6h16M10 12h10M6 18h14" : alignIs === "c" ? "M4 6h16M7 12h10M5 18h14" : "M4 6h16M4 12h10M4 18h14"} /></Btn>
            <Btn label="Align Up and Down" pop="va"><I d={f.va === "t" ? "M4 4h16M12 20V8M8 12l4-4 4 4" : f.va === "m" ? "M4 12h16M12 3v5M12 21v-5" : "M4 20h16M12 4v12M8 12l4 4 4-4"} /></Btn>
            <Btn label="Text Wrapping" pop="wr"><I d="M4 6h16M4 12h13a3 3 0 010 6h-4M15 15l-3 3 3 3M4 18h4" /></Btn>
            <i />
            <Btn label="Link" keys="Ctrl+K" on={!!f.ln} go={() => dialog("link")}><I d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1" /></Btn>
            <Btn label="Note" keys="Shift+F2" on={!!f.nt} go={() => dialog("note")}><I d="M5 4h14v11l-5 5H5zM14 20v-5h5M8 9h8M8 13h4" /></Btn>
            <Btn label="Checkbox" on={!!f.cb} go={boxes}><I d="M4 4h16v16H4zM8 12l3 3 5-6" /></Btn>
            <Btn label="Dropdown" on={f.dd !== undefined} go={() => dialog("list")}><I d="M3 6h18v12H3zM9 11l3 3 3-3" /></Btn>
            <Btn label="Chart" go={addChart}><I d="M5 20V10M12 20V4M19 20v-7M3 20h18" /></Btn>
            <i />
            <Btn label="Rows and Columns" pop="rc"><I d="M4 5h16v14H4zM4 10h16M10 5v14" /></Btn>
            <Btn label="Sort" pop="so"><I d="M7 5v14M4 16l3 3 3-3M14 6h6M14 12h5M14 18h3" /></Btn>
            <Btn label="Filter" on={!!fl} go={toggleFilter}><I d="M4 5h16l-6 8v6l-4-2v-4z" /></Btn>
            <Btn label="Functions" pop="fx"><span className="sh-tx">Σ</span></Btn>
            <i />
            <Btn label="Find and Replace" keys="Ctrl+F" on={!!find} go={() => (find ? (setFind(null), focus()) : openFind(true))}><I d="M10.5 4a6.5 6.5 0 100 13 6.5 6.5 0 000-13zM20 20l-4.8-4.8" /></Btn>
            <Btn label="Clear Formatting" keys="Ctrl+\" go={plain}><I d="M6 5h12M12 5l-2 14M5 19h6M15 15l5 5M20 15l-5 5" /></Btn>
            <Btn label={full ? "Leave Full Screen" : "Full Screen"} on={full} go={() => setFull(!full)}><I d={full ? "M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" : "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"} /></Btn>
          </div>
        </PopCtx.Provider>
      )}
      {find && (
        <form className="sh-find" role="search" aria-label="Find in this sheet" onSubmit={(e) => { e.preventDefault(); nextHit(1); }} onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setFind(null); focus(); } if (e.key === "Enter" && e.shiftKey) { e.preventDefault(); nextHit(-1); } }}>
          <input data-find="" type="text" aria-label="Find" placeholder="Find" value={find.q} onChange={(e) => setFind({ ...find, q: e.target.value })} />
          <span className="sh-count" role="status">{find.q ? (hits.length ? `${hitAt >= 0 ? `${hitAt + 1} of ` : ""}${hits.length}` : "None") : ""}</span>
          <button type="button" className="sh-btn" aria-label="Previous Match" title="Previous Match" disabled={!hits.length} onClick={() => nextHit(-1)}><Chevron dir="up" size={15} /></button>
          <button type="button" className="sh-btn" aria-label="Next Match" title="Next Match" disabled={!hits.length} onClick={() => nextHit(1)}><Chevron dir="down" size={15} /></button>
          {find.replace && <>
            <input type="text" aria-label="Replace With" placeholder="Replace with" value={find.to} onChange={(e) => setFind({ ...find, to: e.target.value })} />
            <button type="button" className="btn btn-ghost btn-sm" disabled={!hits.length} onClick={replaceOne}>Replace</button>
            <button type="button" className="btn btn-ghost btn-sm" disabled={!hits.length} onClick={replaceAll}>Replace All</button>
          </>}
          <label><input type="checkbox" checked={find.exact} onChange={(e) => setFind({ ...find, exact: e.target.checked })} /> Match Case</label>
          <label><input type="checkbox" checked={find.whole} onChange={(e) => setFind({ ...find, whole: e.target.checked })} /> Whole Cell</label>
          {names.length > 1 && <label><input type="checkbox" checked={find.all} onChange={(e) => setFind({ ...find, all: e.target.checked })} /> All Tabs</label>}
          <button type="button" className="sh-btn sh-x" aria-label="Close Find" title="Close" onClick={() => { setFind(null); focus(); }}>×</button>
        </form>
      )}
      <div className="sh-fx">
        <NameBox text={on ? (ed ? cellName(ed.at.r, ed.at.c) : single ? cellName(cur.r, cur.c) : areaText(area(b))) : ""} names={book.nr} go={goName} />
        <input
          ref={bar}
          aria-label="What’s in the cell"
          placeholder={edit ? "Type here. Start with = for a formula" : ""}
          readOnly={!edit}
          value={(ed ? ed.text : s.m[cur.r]?.[cur.c] ?? "").replace(/\n/g, " ")}
          onFocus={() => { setOn(true); if (!edit) return; if (raw().includes("\n") && !edRef.current) { start(raw(), "edit"); return; } if (edRef.current) setEd({ ...edRef.current, mode: "bar" }); else start(raw(), "bar"); }}
          onChange={onType}
          onSelect={(e) => setCaret(e.currentTarget.selectionStart ?? 0)}
          onKeyDown={onKey}
        />
      </div>
      <div className="sh-scroll" ref={scroll} onMouseDown={onDown} onClick={onClick}
        onScroll={(e) => { const y = e.currentTarget.scrollTop; if (Math.abs(y - vp.top) > 220 || (y === 0 && vp.top)) setVp({ ...vp, top: y }); else if ((fr || fc) && on && (blocks.some(stuck) || (cutAt && stuck(cutAt.box)))) tick((n) => n + 1); }}
        onPointerDown={(e) => { if (!edit) return; const h = (e.target as Element).closest<HTMLElement>("[data-rr]"), w = (e.target as Element).closest<HTMLElement>("[data-rc]"); if (h) resize(e, "h", +h.dataset.rr!); else if (w) resize(e, "w", +w.dataset.rc!); }}
        onDoubleClick={(e) => { const el = e.target as Element, w = el.closest<HTMLElement>("[data-rc]"), h = el.closest<HTMLElement>("[data-rr]"); if (w) return autofit(allRows && +w.dataset.rc! >= b.c1 && +w.dataset.rc! <= b.c2 ? cols.filter((c) => c >= b.c1 && c <= b.c2) : [+w.dataset.rc!]); if (h) return autorow([+h.dataset.rr!]); const at = hit(el); if (at && !touch.current && !edRef.current && !el.closest("[data-chk],[data-dd],[data-fb]")) start(raw(at.r, at.c), "edit"); }}
        onContextMenu={(e) => { if (!edit || touch.current || !(hit(e.target) || (e.target as Element).closest("[data-col],[data-row]"))) return; e.preventDefault(); commit(); setPop({ kind: "cx", x: e.clientX, y: e.clientY }); }}>
        <table role="grid" aria-label={label} aria-readonly={!edit} aria-rowcount={nR} aria-colcount={nC} style={{ width: RN + lefts[nC]! }}>
          <colgroup><col style={{ width: RN }} />{cols.map((c) => <col key={c} style={{ width: widths[c] }} />)}</colgroup>
          <thead>
            <tr>
              <th className="sh-corner" data-all="" title="Select All" />
              {cols.map((c, i) => {
                const picked2 = on && blocks.some((q) => c >= q.c1 && c <= q.c2), hid = (cols[i + 1] ?? nC) - c - 1;
                return (
                  <th key={c} data-col={c} className={[picked2 && "in", picked2 && edit && allRows && !allCols && "grab", c < fc && "fz", c < fc && !cols.some((q) => q > c && q < fc) && "edge"].filter(Boolean).join(" ") || undefined} style={c < fc ? { left: stickL[c] } : undefined} title={edit && picked2 && allRows && !allCols ? "Drag to Move" : undefined} scope="col">
                    {colName(c)}
                    {hid > 0 && <button type="button" className="sh-un" data-un={`c:${c + 1}:${hid}`} aria-label="Show Hidden Columns" title="Show Hidden Columns" />}
                    {edit && <span className="sh-rc" data-rc={c} />}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.top.map((r) => row(r, HH + tops[r]!))}
            {rows.before > 0 && <tr className="sh-gap" aria-hidden="true"><td colSpan={cols.length + 1} style={{ height: rows.before }} /></tr>}
            {rows.list.map((r) => row(r, null))}
            {rows.after > 0 && <tr className="sh-gap" aria-hidden="true"><td colSpan={cols.length + 1} style={{ height: rows.after }} /></tr>}
          </tbody>
        </table>
        <textarea
          data-autosave
          ref={ta}
          className={`sh-ta${ed && ed.tab === t && ed.mode !== "bar" ? " on" : ""}${ed && ed.tab === t && ed.mode === "bar" ? " bar" : ""}`}
          style={ed ? Object.fromEntries(Object.entries({ ...cellStyle({ ...(cur.r === 0 && !x?.z ? { b: 1 } : {}), ...f, bg: undefined, tc: undefined }, isFormula(ed.text) ? "x" : ed.text) }).filter(([k]) => k !== "verticalAlign")) : undefined}
          aria-label={`${label}, cell ${cellName(cur.r, cur.c)}${here ? `, ${show(here, f)}` : ", empty"}${f.nt ? `, note: ${f.nt}` : ""}`}
          readOnly={!edit}
          inputMode={ed ? "text" : "none"}
          maxLength={ed ? (cur.r ? max.cell : max.head) : undefined}
          value={ed ? ed.text : ""}
          spellCheck={false}
          autoCapitalize="off"
          rows={1}
          onFocus={() => { setOn(true); if (edRef.current?.mode === "bar" && edRef.current.tab === t) setEd({ ...edRef.current, mode: "edit" }); }}
          onChange={(e) => edit && onType(e)}
          onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
          onKeyDown={onKey}
          onCopy={(e) => copy(e, false)}
          onCut={(e) => copy(e, edit)}
          onPaste={paste}
        />
        {on && !ed && blocks.map((q, i) => (blocks.length > 1 || !single) && <span key={i} className="sh-pickd" aria-hidden="true" style={rect(q)} />)}
        {on && !ed && edit && !more.length && !allRows && !allCols && (["t", "r", "b", "l"] as const).map((k) => { const q = rect(b); return <span key={k} className="sh-edge" data-keep="" aria-hidden="true" onPointerDown={dragCells} style={k === "t" ? { left: q.left, top: q.top - 2, width: q.width, height: 4 } : k === "b" ? { left: q.left, top: q.top + q.height - 3, width: Math.max(0, q.width - 8), height: 4 } : k === "l" ? { left: q.left - 2, top: q.top, width: 4, height: q.height } : { left: q.left + q.width - 3, top: q.top, width: 4, height: Math.max(0, q.height - 8) }} />; })}
        {reads.map((q, i) => <span key={i} className="sh-read" aria-hidden="true" style={{ ...rect(q.box), "--rc": q.color } as React.CSSProperties} />)}
        {cutAt && cutAt.tab === t && cutAt.box.r2 < nR && cutAt.box.c2 < nC && <span className="sh-ring" aria-hidden="true" style={rect(cutAt.box)} />}
        {on && !ed && !more.length && (() => { const q = trim(b), at = rect(q); return <span className={`sh-knob${edit ? " fill" : ""}${q.r2 < fr || q.c2 < fc ? " up" : ""}`} data-keep="" title={edit ? "Drag to Fill" : undefined} aria-hidden="true" style={{ left: at.left + at.width, top: at.top + at.height }} onPointerDown={onKnob} onDoubleClick={(e) => { e.stopPropagation(); if (edit) fillDown(); }} />; })()}
        {ring && <span className="sh-ring" aria-hidden="true" style={rect(ring)} />}
        {drop && <span className="sh-line" aria-hidden="true" style={drop.axis === "r" ? { left: 0, top: HH + tops[drop.at]! - 2, width: RN + lefts[nC]!, height: 3 } : { top: 0, left: RN + lefts[drop.at]! - 2, height: HH + tops[nR]!, width: 3 }} />}
        {x?.ch?.map((q, i) => <ChartBox key={i} q={q} on={chartOn === i} edit={edit} pick={() => { commit(); setChartOn(i); }} set={(n) => setChart(i, n)} open={() => dialog("chart", i)}><ChartView q={q} s={s} v={vals} off={off} /></ChartBox>)}
        {(linkHere || (f.nt && on && !ed && single)) && !pop && !dlg && !ring && (
          <div className="sh-card" data-keep="" style={rect(b).left + rect(b).width + 290 < (scroll.current?.scrollLeft ?? 0) + vp.w ? { left: rect(b).left + rect(b).width + 9, top: rect(b).top } : { left: rect(b).left, top: rect(b).top + rect(b).height + 9 }}>
            {linkHere && <a href={linkHere} target="_blank" rel="noopener noreferrer">{linkHere.replace(/^(https?:\/\/|mailto:)/, "").replace(/\/$/, "")}</a>}
            {f.nt && <p>{f.nt}</p>}
          </div>
        )}
      </div>
      {(edit || names.length > 1) && (
        <div className="sh-tabs">
          {edit && <button type="button" className="sh-btn" aria-label="Add a Tab" title={`Add a Tab (${key("Shift+F11", isMac)})`} onMouseDown={(e) => e.preventDefault()} onClick={() => addTab(undefined, t + 1)}>+</button>}
          <div role="group" aria-label="Tabs">
            {names.map((n, i) => naming === i
              ? <input key={i} className="sh-ren" autoFocus aria-label="Tab Name" defaultValue={n} maxLength={60} onFocus={(e) => e.currentTarget.select()} onBlur={(e) => nameTab(i, e.currentTarget.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); focus(); } if (e.key === "Escape") { e.stopPropagation(); setNaming(null); focus(); } }} />
              : (
                <span key={i} className={`sh-tab${i === t ? " on" : ""}`} style={book.tabs[i]!.x?.tab ? { boxShadow: `inset 0 -3px 0 ${book.tabs[i]!.x!.tab}` } : undefined} onContextMenu={(e) => { if (!edit) return; e.preventDefault(); setPop({ kind: "tab", x: e.clientX, y: e.clientY, tab: i }); }}>
                  <button type="button" aria-current={i === t} onMouseDown={(e) => e.preventDefault()} onClick={() => i !== t && goTab(i)} onDoubleClick={() => edit && setNaming(i)}>{n}</button>
                  {edit && i === t && <button type="button" className="sh-tabm" data-pop="tab" aria-label={`${n} Menu`} aria-haspopup="menu" onMouseDown={(e) => e.preventDefault()} onClick={(e) => { const q = e.currentTarget.getBoundingClientRect(); setPop(pop?.kind === "tab" ? null : { kind: "tab", x: q.left, y: q.bottom + 4, tab: i }); }}><Chevron dir="down" size={12} /></button>}
                </span>
              ))}
          </div>
        </div>
      )}
      <div className="sh-foot" role="status">
        {fl && Object.keys(fl.h ?? {}).length > 0 && <><span>{visible.filter((r) => r > fl.r && r < dR).length} of {Math.max(0, dR - fl.r - 1)} rows</span>{edit && <button type="button" className="sh-link" onClick={() => { commit(); setX({ fl: { ...fl, h: undefined } }); }}>Show All</button>}</>}
        {nums && nums.n > 1 ? <><span>Sum {say(nums.sum)}</span><span>Average {say(nums.sum / nums.n)}</span><span>Min {say(nums.lo)}</span><span>Max {say(nums.hi)}</span><span>Count {nums.count}</span></>
          : nums && nums.count > 1 ? <span>Count {nums.count}</span> : <span>{dR} row{dR === 1 ? "" : "s"}, {dC} column{dC === 1 ? "" : "s"}</span>}
      </div>
      {ed && (offers.length > 0 || inFn) && <Offers anchor={box} list={offers} at={pickAt} fn={inFn} named={book.nr} pick={accept} text={ed.text} />}
      {pop && (
        <Pop at={pop} onClose={() => { shut(); focus(); }}>
          {pop.kind.startsWith("m:") && <Menu items={menus.find(([n]) => `m:${n}` === pop.kind)?.[1] ?? []} done={shut} />}
          {pop.kind === "tc" && <Swatches label="Text Color" named="tc" none="Automatic" now={f.tc} pick={(c) => { shut(); setFmt((q) => ({ ...q, tc: c })); }} />}
          {pop.kind === "bg" && <Swatches label="Fill Color" named="bg" none="No Fill" now={f.bg} pick={(c) => { shut(); setFmt((q) => ({ ...q, bg: c })); }} />}
          {pop.kind === "nf" && <Menu items={nfItems} done={shut} />}
          {pop.kind === "ff" && <Menu items={fontItems} done={shut} />}
          {pop.kind === "al" && <Menu items={alItems} done={shut} />}
          {pop.kind === "va" && <Menu items={vaItems} done={shut} />}
          {pop.kind === "wr" && <Menu items={wrapItems} done={shut} />}
          {pop.kind === "mg" && <Menu items={mergeItems} done={shut} />}
          {pop.kind === "rc" && <Menu items={lineItems} done={shut} />}
          {pop.kind === "so" && <Menu items={sortItems} done={shut} />}
          {pop.kind === "fx" && <Menu items={fxItems} done={shut} />}
          {pop.kind === "tab" && pop.tab !== undefined && <Menu items={tabMenu(pop.tab)} done={shut} />}
          {pop.kind === "bd" && (
            <div className="sh-bds">
              <div role="group" aria-label="Borders">{([["All Borders", "all", "M4 4h16v16H4zM12 4v16M4 12h16"], ["Inner Borders", "inner", "M12 4v16M4 12h16"], ["Inner Lines Across", "h", "M4 12h16"], ["Inner Lines Down", "v", "M12 4v16"], ["Outer Borders", "outer", "M4 4h16v16H4z"], ["Left Border", "l", "M4 4v16"], ["Top Border", "t", "M4 4h16"], ["Right Border", "r", "M20 4v16"], ["Bottom Border", "b", "M4 20h16"], ["No Borders", "none", "M5 5l14 14M19 5L5 19"]] as const).map(([n, id, d]) => <button key={id} type="button" className="sh-btn" aria-label={n} title={n} onClick={() => borders(id)}><I d={d} /></button>)}</div>
              <label>Style<select className="input" value={line.bs} onChange={(e) => setLine({ ...line, bs: +e.target.value })}><option value={1}>Thin</option><option value={2}>Thick</option><option value={3}>Dashed</option><option value={4}>Dotted</option><option value={5}>Double</option></select></label>
              <label>Color<input type="color" value={line.bc ?? "#000000"} onChange={(e) => setLine({ ...line, bc: e.target.value })} /></label>
            </div>
          )}
          {pop.kind === "dd" && (() => { const list = listOf(cur.r, cur.c) ?? [], set = (v: string) => { shut(); emit(put(S(), [{ ...cur, t: v }])); focus(); }; return <>{list.map((v) => <button key={v} type="button" role="menuitemradio" aria-checked={v === here} onClick={() => set(v)}><span>{v}</span>{v === here && <span aria-hidden="true">✓</span>}</button>)}<hr />{here && <button type="button" role="menuitem" onClick={() => set("")}>Clear</button>}<button type="button" role="menuitem" onClick={() => { shut(); dialog("list"); }}>Edit Choices</button></>; })()}
          {pop.kind === "cx" && <Menu done={shut} items={[...clipItems, null, ...lineItems, null, allRows && !allCols && { t: "Sort Sheet A to Z", go: () => sort(false, b.c1) }, allRows && !allCols && { t: "Sort Sheet Z to A", go: () => sort(true, b.c1) }, !allRows && !allCols && { t: "Link", k: "Ctrl+K", go: () => dialog("link") }, !allRows && !allCols && { t: f.nt ? "Edit Note" : "Note", k: "Shift+F2", go: () => dialog("note") }, { t: "Conditional Formatting", go: () => dialog("rules") }, { t: "Data Validation", go: () => dialog("checks") }, null, { t: "Clear Cells", k: "Delete", go: clear }, { t: "Clear Formatting", go: plain }]} />}
          {pop.kind === "fl" && pop.col !== undefined && fl && (
            <Filter
              values={[...new Set(Array.from({ length: Math.max(0, dR - fl.r - 1) }, (_, i) => show(vals[fl.r + 1 + i]?.[pop.col!] ?? "", s.c[`${fl.r + 1 + i}:${pop.col}`])))].sort((p, q) => p.localeCompare(q, "en", { numeric: true }))}
              now={fl.h?.[pop.col] ?? {}}
              set={(q) => setCol(pop.col!, q)}
              sort={edit ? (d) => { const c = pop.col!; shut(); sortNow(fl.r + 1, dR - 1, [{ c, down: d }], fl.c1, fl.c2); } : null}
            />
          )}
        </Pop>
      )}
      {edit && <input ref={file} type="file" hidden accept=".csv,.tsv,.txt,.xlsx" onChange={(e) => { const q = e.target.files?.[0]; e.target.value = ""; if (q) void bringIn(q); }} />}
      {dlg && <Dialogs key={`${dlg.k}${dlg.i ?? ""}`} d={dlg} x={ctl} />}
    </div>
  );
}

function NameBox({ text, names, go }: { text: string; names: Record<string, string>; go: (t: string) => void }) {
  const [v, setV] = useState<string | null>(null), id = useId();
  return (
    <>
      <input className="sh-name" aria-label="Name Box" title="Type a cell or a range to go to it, or a name to give these cells" list={Object.keys(names).length ? id : undefined} value={v ?? text} onFocus={(e) => { setV(text); const el = e.currentTarget; requestAnimationFrame(() => el.select()); }} onChange={(e) => setV(e.target.value)} onBlur={() => setV(null)}
        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); const t = e.currentTarget.value; setV(null); go(t); } if (e.key === "Escape") { e.preventDefault(); setV(null); go(""); } }} />
      {Object.keys(names).length > 0 && <datalist id={id}>{Object.keys(names).map((n) => <option key={n} value={n} />)}</datalist>}
    </>
  );
}

// While a formula is typed: the functions that start that way, and what the open one wants.
function Offers({ anchor, list, at, fn, named, pick, text }: { anchor: () => HTMLElement | null; list: string[]; at: number; fn: string; named: Record<string, string>; pick: (n: string) => void; text: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!, q = anchor()?.getBoundingClientRect();
    if (!q) return;
    const under = q.bottom + 4 + el.offsetHeight < window.innerHeight;
    el.style.left = `${Math.max(8, Math.min(q.left, window.innerWidth - el.offsetWidth - 8))}px`;
    el.style.top = `${under ? q.bottom + 4 : Math.max(8, q.top - el.offsetHeight - 4)}px`;
  }, [list, fn, text, anchor]);
  const help = list.length ? null : fnHelp(fn);
  return (
    <div className="sh-offers" ref={ref} onMouseDown={(e) => e.preventDefault()}>
      {list.map((n, i) => <button key={n} type="button" tabIndex={-1} className={i === Math.max(0, at - 1) ? "on" : undefined} onClick={() => pick(n)}><b>{n}</b><span>{named[n] ?? fnHelp(n)?.say}</span></button>)}
      {help && <p className="sh-hint"><b>{fn}({help.args})</b><span>{help.say}</span></p>}
    </div>
  );
}

// A chart over the cells: drag it, drag its corner, or open it to change it.
function ChartBox({ q, on, edit, pick, set, open, children }: { q: Chart; on: boolean; edit: boolean; pick: () => void; set: (q: Chart | null) => void; open: () => void; children: React.ReactNode }) {
  const [now, setNow] = useState<Chart | null>(null), c = now ?? q;
  const drag = (e: React.PointerEvent, how: "move" | "size") => {
    if (!edit || e.button) return;
    e.stopPropagation();
    pick();
    const el = e.currentTarget as HTMLElement, x = e.clientX, y = e.clientY;
    let next: Chart | null = null;
    el.setPointerCapture(e.pointerId);
    el.onpointermove = (m) => { const dx = m.clientX - x, dy = m.clientY - y; if (!next && Math.abs(dx) + Math.abs(dy) < 4) return; next = how === "move" ? { ...q, x: Math.max(0, q.x + dx), y: Math.max(0, q.y + dy) } : { ...q, w: Math.max(220, Math.min(1600, q.w + dx)), h: Math.max(160, Math.min(1200, q.h + dy)) }; setNow(next); };
    el.onpointerup = el.onpointercancel = () => { el.onpointermove = el.onpointerup = el.onpointercancel = null; setNow(null); if (next) set(next); };
  };
  return (
    <div className={`sh-chart${on ? " on" : ""}`} data-keep="" tabIndex={0} role="group" aria-label={q.t || "Chart"} style={{ left: RN + c.x, top: HH + c.y, width: c.w, height: c.h }} onPointerDown={(e) => { if (!(e.target as Element).closest("button")) drag(e, "move"); }} onDoubleClick={() => edit && open()} onKeyDown={(e) => { if (edit && e.target === e.currentTarget) { if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); set(null); } if (e.key === "Enter") { e.preventDefault(); open(); } } }}>
      {children}
      {edit && <div className="sh-cbtn"><button type="button" onClick={open}>Edit</button><button type="button" onClick={() => set(null)}>Delete</button></div>}
      {edit && on && <span className="sh-csize" aria-hidden="true" onPointerDown={(e) => drag(e, "size")} />}
    </div>
  );
}
