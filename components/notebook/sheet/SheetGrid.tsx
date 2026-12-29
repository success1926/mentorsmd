"use client";

import { createContext, memo, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  alignOf, cellName, colName, cleanChoices, compute, decimalsOf, deleteCols, deleteRows, FILL_COLORS, fillValue, fromSheet, fromTsv, grow, insertCols, insertRows, isFormula, listFor, MAX_CHOICES, moveCols, moveRefs, moveRows, NB_SHEET_MAX, parseNum, show, sortRows,
  TEXT_COLORS, tidyFormula, toSheet, toTsv, upper, type CellFmt, type Sh, type SheetData, type SheetLimits,
} from "@/lib/notebook/sheet";
import Dialog from "../Dialog";
import { Chevron } from "../icons";
import { toast } from "../toast";
import "./sheet.css";

// A sheet that works like Excel: the Notebook's sheets. It only shows and changes the grid
// it's given; whoever holds it saves (onChange gets the whole new grid). Row 1 is the column names.
// edit=false: look, select and copy only (parents, consultants, admins).

const W = 120; // a column's width, unless it was changed
const RN = 42; // the row numbers' width
type At = { r: number; c: number };
type Box = { r1: number; r2: number; c1: number; c2: number };
// mode: typing started by typing (arrows leave), editing by F2, a double click or the bar (arrows move the caret).
type Edit = { text: string; mode: "type" | "edit" | "bar"; before: Sh; point: { start: number; end: number; from: At } | null };
// What was last copied here: pasting it back brings looks and formulas too.
let clip: { text: string; rows: { m: string; f?: CellFmt; r: number; c: number }[][]; cut: boolean; lists: string[][] } | null = null;

const mac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
const key = (s: string) => (mac ? s.replaceAll("Ctrl+", "⌘").replaceAll("Shift+", "⇧").replaceAll("Alt+", "⌥") : s);
const boxOf = (a: At, b: At): Box => ({ r1: Math.min(a.r, b.r), r2: Math.max(a.r, b.r), c1: Math.min(a.c, b.c), c2: Math.max(a.c, b.c) });

// What each function wants, shown while it's being typed.
const HINTS: Record<string, string> = {
  SUM: "SUM(B2:B9)", AVERAGE: "AVERAGE(B2:B9)", COUNT: "COUNT(B2:B9)", COUNTA: "COUNTA(B2:B9) counts cells that aren’t empty", MIN: "MIN(B2:B9)", MAX: "MAX(B2:B9)", MEDIAN: "MEDIAN(B2:B9)",
  IF: 'IF(B2>=510, "Yes", "No")', IFERROR: 'IFERROR(B2/C2, "")', AND: "AND(B2>5, C2>5)", OR: "OR(B2>5, C2>5)", NOT: "NOT(B2=5)",
  COUNTIF: 'COUNTIF(B2:B9, "Done")', SUMIF: 'SUMIF(A2:A9, "Clinical", B2:B9)', AVERAGEIF: 'AVERAGEIF(A2:A9, "Clinical", B2:B9)',
  ROUND: "ROUND(B2, 1)", ABS: "ABS(B2)", CONCATENATE: 'CONCATENATE(A2, " ", B2)', LEN: "LEN(A2)", UPPER: "UPPER(A2)", LOWER: "LOWER(A2)", TRIM: "TRIM(A2)", TODAY: "TODAY()",
};
const YES = /^(true|yes|y|x|1|✓|done)$/i;
const NO = /^(false|no|n|0|)$/i;

export default function SheetGrid({ grid, edit, label, onChange, max = NB_SHEET_MAX }: { grid: SheetData; edit: boolean; label: string; onChange: (g: SheetData) => void; max?: SheetLimits }) {
  // The working copy. cache: the one just sent out, so it isn't rebuilt from what comes back.
  const cache = useRef<{ g: SheetData; s: Sh } | null>(null);
  const s = useMemo(() => (cache.current?.g === grid ? cache.current.s : toSheet(grid)), [grid]);
  const now = useRef(s);
  now.current = s;
  const vals = useMemo(() => compute(s.m), [s.m]);
  const undo = useRef<Sh[]>([]);
  const redo = useRef<Sh[]>([]);
  const [, tick] = useState(0);
  const [cur, setCur] = useState<At>({ r: 0, c: 0 });
  const [end, setEnd] = useState<At>({ r: 0, c: 0 });
  const [on, setOn] = useState(false); // has been clicked into
  const [ed, setEdState] = useState<Edit | null>(null);
  const edRef = useRef<Edit | null>(null);
  const setEd = (e: Edit | null) => { edRef.current = e; setEdState(e); };
  const [hide, setHide] = useState<Record<number, string[]> | null>(null); // filter: what's unticked, per column
  const [size, setSize] = useState<{ axis: "w" | "h"; i: number; px: number } | null>(null);
  const [pop, setPop] = useState<{ kind: string; x: number; y: number; col?: number } | null>(null);
  const [help, setHelp] = useState(false);
  const [lists, setLists] = useState<string | null>(null); // the dropdown pop-up: its choices, one on each line
  const [find, setFind] = useState<{ q: string; to: string; exact: boolean; replace: boolean } | null>(null);
  const [drop, setDrop] = useState<{ axis: "r" | "c"; at: number } | null>(null); // where dragged rows or columns will land
  const [fillTo, setFillTo] = useState<Box | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const ta = useRef<HTMLTextAreaElement>(null);
  const bar = useRef<HTMLInputElement>(null);
  const touch = useRef(false);
  const leave = useRef(false); // Esc, then Tab, goes on past the sheet
  const reopen = useRef(false); // closing and opening the phone's keyboard isn't leaving the cell
  const drag = useRef<"cells" | "rows" | "cols" | "point" | null>(null);

  // A newer copy came from outside (another window): nothing here can be undone into it.
  useEffect(() => {
    if (cache.current && cache.current.g !== grid) { undo.current = []; redo.current = []; setEd(null); tick((n) => n + 1); }
    cache.current = { g: grid, s: now.current };
  }, [grid]);

  const R = s.m.length, C = s.m[0]?.length ?? 0;
  const nR = edit ? Math.min(max.rows + 1, Math.max(R + 5, 18)) : R;
  const nC = edit ? Math.min(max.cols, Math.max(C + 1, 8)) : C;
  // Never past the sheet (a paste that was cut short).
  const b = boxOf({ r: Math.min(cur.r, Math.max(0, nR - 1)), c: Math.min(cur.c, Math.max(0, nC - 1)) }, { r: Math.min(end.r, Math.max(0, nR - 1)), c: Math.min(end.c, Math.max(0, nC - 1)) });
  const allCols = b.c1 === 0 && b.c2 === nC - 1, allRows = b.r1 === 0 && b.r2 === nR - 1; // whole rows, whole columns
  const visible = useMemo(() => {
    const out: number[] = [];
    const f = hide ? Object.entries(hide).filter(([, x]) => x.length) : [];
    for (let r = 0; r < nR; r++) if (r === 0 || r >= R || !f.length || f.every(([c, x]) => !x.includes(show(vals[r]![+c] ?? "", s.c[`${r}:${c}`])))) out.push(r);
    return out;
  }, [hide, vals, s.c, nR, R]);
  const filtered = visible.length < nR;
  const inBox = (x: Box = b) => visible.filter((r) => r >= x.r1 && r <= x.r2);

  // ---- changing -------------------------------------------------------------
  const emit = (next: Sh, from: Sh | null = now.current) => {
    if (next === now.current && !from) return;
    if (from) { undo.current = [...undo.current.slice(-99), from]; redo.current = []; }
    now.current = next;
    const g = fromSheet(next);
    cache.current = { g, s: next };
    onChange(g);
    tick((n) => n + 1);
  };
  const step = (from: React.RefObject<Sh[]>, to: React.RefObject<Sh[]>) => {
    commit();
    const last = from.current[from.current.length - 1];
    if (!last) return;
    from.current = from.current.slice(0, -1);
    to.current = [...to.current, now.current];
    emit(last, null);
  };
  const doUndo = () => step(undo, redo);
  const doRedo = () => step(redo, undo);
  const clipTo = (t: string, r: number) => t.slice(0, r === 0 ? max.head : max.cell);
  const put = (from: Sh, cells: { r: number; c: number; t?: string; f?: CellFmt | null }[]): Sh => {
    const g = grow(from, Math.max(...cells.map((x) => x.r)) + 1, Math.max(...cells.map((x) => x.c)) + 1);
    const m = [...g.m], c = { ...g.c }, own = new Set<number>();
    for (const x of cells) {
      if (x.t !== undefined) {
        if (!own.has(x.r)) { m[x.r] = [...m[x.r]!]; own.add(x.r); }
        m[x.r]![x.c] = clipTo(x.t, x.r);
      }
      if (x.f === null) delete c[`${x.r}:${x.c}`];
      else if (x.f) c[`${x.r}:${x.c}`] = x.f;
    }
    return { ...g, m: own.size ? m : g.m, c: cells.some((x) => x.f !== undefined) ? c : g.c };
  };
  // Whole rows and columns stop at what's filled in, so making column B bold doesn't add empty rows.
  const trim = (x: Box): Box => ({ ...x, r2: x.r1 === 0 && x.r2 >= nR - 1 ? Math.max(0, R - 1) : x.r2, c2: x.c1 === 0 && x.c2 >= nC - 1 ? Math.max(0, C - 1) : x.c2 });
  const cellsIn = (x: Box) => { const t = trim(x); return inBox(t).flatMap((r) => Array.from({ length: t.c2 - t.c1 + 1 }, (_, i) => ({ r, c: t.c1 + i }))); };
  const fmtAt = (r: number, c: number): CellFmt => now.current.c[`${r}:${c}`] ?? {};
  const setFmt = (change: (f: CellFmt) => CellFmt) => {
    commit();
    const list = cellsIn(b);
    if (!list.length) return;
    emit(put(now.current, list.map(({ r, c }) => {
      const f = Object.fromEntries(Object.entries(change({ ...fmtAt(r, c) })).filter(([, v]) => v !== undefined)) as CellFmt;
      return { r, c, f: Object.keys(f).length ? f : null };
    })));
    focus();
  };
  const toggle = (k: "b" | "i" | "u" | "s" | "w") => {
    const all = cellsIn(b).every(({ r, c }) => fmtAt(r, c)[k]);
    setFmt((f) => ({ ...f, [k]: all ? undefined : 1 }));
  };
  const plain = () => setFmt((x) => ({ cb: x.cb, dd: x.dd })); // a checkbox and a dropdown aren't looks
  const clear = () => { const list = cellsIn(b).filter(({ r, c }) => now.current.m[r]?.[c]); if (list.length) emit(put(now.current, list.map((x) => ({ ...x, t: "" })))); };

  // ---- typing in a cell -----------------------------------------------------
  const start = (text: string, mode: Edit["mode"]) => { if (edit) { setEnd(cur); setEd({ text, mode, before: now.current, point: null }); } };
  const type = (text: string) => {
    const e = edRef.current ?? { text: "", mode: "type" as const, before: now.current, point: null };
    if (!edRef.current) setEnd(cur);
    setEd({ ...e, text, point: null });
    // Words save as they're typed; a formula only once it's finished.
    if (!isFormula(text) && (now.current.m[cur.r]?.[cur.c] ?? "") !== text) emit(put(now.current, [{ ...cur, t: text }]), null);
  };
  function commit() {
    const e = edRef.current;
    if (!e) return;
    setEd(null);
    let t = e.text;
    const at = fmtAt(cur.r, cur.c);
    if (isFormula(t.trim())) t = tidyFormula(t);
    else if (at.dd !== undefined && t.trim() && t !== (e.before.m[cur.r]?.[cur.c] ?? "")) {
      const list = now.current.o?.[at.dd] ?? [], hit = list.find((x) => x.toLowerCase() === t.trim().toLowerCase());
      if (hit === undefined && list.length) { toast("Pick one of the choices in this cell’s dropdown.", { error: true }); if (now.current !== e.before) emit(e.before, null); return; }
      t = hit ?? t;
    } else if (at.cb && t.trim()) t = YES.test(t.trim()) ? "TRUE" : NO.test(t.trim()) ? "FALSE" : t;
    else if (fmtAt(cur.r, cur.c).nf === "p" && cur.r > 0 && !t.includes("%") && parseNum(t) !== null && t !== (e.before.m[cur.r]?.[cur.c] ?? "")) t = `${t.trim()}%`;
    if (t === (e.before.m[cur.r]?.[cur.c] ?? "")) { if (now.current !== e.before) emit(e.before, null); return; }
    emit(put(now.current, [{ ...cur, t }]), e.before);
  }
  const cancel = () => { const e = edRef.current; setEd(null); if (e && now.current !== e.before) emit(e.before, null); };
  const focus = () => { ta.current?.focus({ preventScroll: true }); setOn(true); };
  // In a formula, clicking a cell types its name.
  const canPoint = () => { const e = edRef.current; if (!e || !isFormula(`${e.text} `)) return false; const el = e.mode === "bar" ? bar.current : ta.current; const at = el?.selectionStart ?? e.text.length; return !!e.point || /[=+\-*/(,:;&<>]\s*$/.test(e.text.slice(0, at)); };
  const point = (a: At, to: At) => {
    const e = edRef.current!;
    const el = e.mode === "bar" ? bar.current : ta.current;
    const at = e.point ?? { start: el?.selectionStart ?? e.text.length, end: el?.selectionStart ?? e.text.length, from: a };
    const x = boxOf(at.from, to);
    const name = x.r1 === x.r2 && x.c1 === x.c2 ? cellName(x.r1, x.c1) : `${cellName(x.r1, x.c1)}:${cellName(x.r2, x.c2)}`;
    setEd({ ...e, text: e.text.slice(0, at.start) + name + e.text.slice(at.end), point: { start: at.start, end: at.start + name.length, from: at.from } });
  };

  // ---- moving ---------------------------------------------------------------
  const select = (a: At, to: At = a) => { setCur(a); setEnd(to); };
  const nextRow = (r: number, d: number) => { const i = visible.indexOf(r); return visible[Math.max(0, Math.min(visible.length - 1, i + d))] ?? r; };
  const move = (dr: number, dc: number, extend = false, jump = false) => {
    const from = extend ? end : cur;
    const to = { ...from };
    const full = (r: number, c: number) => !!vals[r]?.[c];
    const one = (p: At): At => (dr ? { ...p, r: nextRow(p.r, dr) } : { ...p, c: Math.max(0, Math.min(nC - 1, p.c + dc)) });
    if (!jump) Object.assign(to, dr && Math.abs(dr) > 1 ? { ...to, r: nextRow(to.r, dr) } : one(to));
    else {
      // To the edge of what's filled in, like Excel.
      let p = one(to);
      const run = full(to.r, to.c) && full(p.r, p.c);
      for (let i = 0; i < 600; i++) {
        const q = one(p);
        if (q.r === p.r && q.c === p.c) break;
        if (run ? !full(q.r, q.c) : full(p.r, p.c)) break;
        p = q;
      }
      if (!run && !full(p.r, p.c)) p = dr > 0 ? { ...p, r: Math.max(to.r, R - 1) } : dc > 0 ? { ...p, c: Math.max(to.c, C - 1) } : p;
      Object.assign(to, p);
    }
    if (extend) setEnd(to);
    else select(to);
  };
  const along = (d: number): boolean => {
    let r = cur.r, c = cur.c + d;
    if (c >= nC || c < 0) { const nr = nextRow(r, d); if (nr === r) return false; r = nr; c = d > 0 ? 0 : nC - 1; }
    select({ r, c });
    return true;
  };
  // Keep the moving corner in sight, past the sticky letters, column names and row numbers.
  useLayoutEffect(() => {
    const box = scroll.current;
    const td = on ? box?.querySelector<HTMLElement>(`[data-k="${end.r}:${end.c}"]`) : null;
    if (!box || !td || drag.current === "rows" || drag.current === "cols") return;
    if (end.c === nC - 1 && b.c1 === 0 && b.c2 === nC - 1 && b.r1 !== b.r2) return;
    const head = end.r === 0 ? 0 : 26 + (box.querySelector<HTMLElement>("tr.sh-head")?.offsetHeight ?? 0);
    const x = td.offsetLeft, y = td.offsetTop;
    // Whole columns don't scroll down to their last row, nor whole rows across to their last column.
    if (end.r > 0 && !(allRows && !allCols)) { if (y - head < box.scrollTop) box.scrollTop = y - head; else if (y + td.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = y + td.offsetHeight - box.clientHeight; }
    if (allCols && !allRows) return;
    if (x - RN < box.scrollLeft) box.scrollLeft = x - RN;
    else if (x + td.offsetWidth > box.scrollLeft + box.clientWidth) box.scrollLeft = x + td.offsetWidth - box.clientWidth;
  }, [end.r, end.c, on]); // eslint-disable-line react-hooks/exhaustive-deps
  // The typing box sits on top of the cell.
  useLayoutEffect(() => {
    const t = ta.current, box = scroll.current;
    const td = box?.querySelector<HTMLElement>(`[data-k="${cur.r}:${cur.c}"]`);
    if (!t || !box || !td) return;
    if (ed && cur.r === 0) box.scrollTop = 0;
    t.style.left = `${td.offsetLeft}px`;
    t.style.top = `${td.offsetTop}px`;
    t.style.width = `${td.offsetWidth}px`;
    t.style.height = `${td.offsetHeight}px`;
    if (ed) {
      t.style.width = `${Math.min(Math.max(td.offsetWidth, Math.min(340, ed.text.length * 8 + 24)), box.clientWidth - RN)}px`;
      t.style.height = `${Math.max(td.offsetHeight, Math.min(220, t.scrollHeight))}px`;
    }
  });
  // Opening a cell with a double click or F2: the caret goes to the end. A phone shows its keyboard only now.
  useEffect(() => {
    const t = ta.current;
    if (!t || ed?.mode !== "edit") return;
    if (touch.current) { reopen.current = true; t.blur(); reopen.current = false; }
    t.focus({ preventScroll: true });
    t.setSelectionRange(t.value.length, t.value.length);
  }, [ed?.mode]);
  // After a formula gets a cell's name by clicking, the caret sits behind it.
  useLayoutEffect(() => {
    if (!ed?.point) return;
    const el = ed.mode === "bar" ? bar.current : ta.current;
    el?.setSelectionRange(ed.point.end, ed.point.end);
  }, [ed]);

  // ---- rows and columns -----------------------------------------------------
  const fit = (what: "rows" | "cols", n: number) => {
    const room = what === "rows" ? max.rows + 1 - now.current.m.length : max.cols - (now.current.m[0]?.length ?? 0);
    if (room >= n) return true;
    toast(what === "rows" ? `A sheet holds ${max.rows} rows.` : `A sheet holds ${max.cols} columns.`, { error: true });
    return false;
  };
  const addRows = (after: boolean) => {
    commit();
    const n = b.r2 - b.r1 + 1, at = Math.max(1, after ? b.r2 + 1 : b.r1);
    if (!fit("rows", n)) return;
    const g = grow(now.current, Math.min(at, max.rows + 1 - n), 1);
    const to = Math.min(at, g.m.length), like = after ? b.r2 : b.r1;
    const next = insertRows(g, to, n);
    // A new row looks like the one it was added from: colors, checkboxes and dropdowns.
    const looks = like > 0 ? Object.entries(g.c).filter(([k]) => k.startsWith(`${like}:`)) : [];
    emit(looks.length ? { ...next, c: { ...next.c, ...Object.fromEntries(looks.flatMap(([k, f]) => Array.from({ length: n }, (_, i) => [`${to + i}:${k.split(":")[1]}`, f]))) } } : next);
    select({ r: at, c: cur.c }, { r: at + n - 1, c: end.c });
    focus();
  };
  const addCols = (after: boolean) => {
    commit();
    const n = b.c2 - b.c1 + 1, at = after ? b.c2 + 1 : b.c1;
    if (!fit("cols", n)) return;
    if (hide) setHide({});
    const g = grow(now.current, 1, Math.min(at, max.cols - n));
    emit(insertCols(g, Math.min(at, g.m[0]!.length), n));
    select({ r: cur.r, c: at }, { r: end.r, c: at + n - 1 });
    focus();
  };
  const dropRows = () => {
    commit();
    const rows = inBox().filter((r) => r > 0 && r < R);
    if (!rows.length) return void (b.r1 === 0 && toast("Row 1 holds the column names. Clear it instead."));
    let next = now.current;
    for (const r of [...rows].reverse()) next = deleteRows(next, r, 1);
    if (next.m.length < 2) next = grow(next, 2, 1);
    emit(next);
    select({ r: Math.max(1, Math.min(rows[0]!, next.m.length - 1)), c: cur.c });
    focus();
  };
  const dropCols = () => {
    commit();
    const c2 = Math.min(b.c2, C - 1);
    if (b.c1 > c2) return;
    if (c2 - b.c1 + 1 >= C) return void toast("Keep at least one column.");
    if (hide) setHide({});
    emit(deleteCols(now.current, b.c1, c2 - b.c1 + 1));
    select({ r: cur.r, c: b.c1 });
    focus();
  };
  // ---- moving whole rows and columns ------------------------------------------
  const moveTo = (axis: "r" | "c", from: number, n: number, to: number) => {
    commit();
    if (axis === "r") {
      if (filtered) return void toast("Show all rows first, then move them.");
      if (from === 0) return void toast("Row 1 holds the column names, so it stays at the top.");
      to = Math.max(1, to);
    }
    if (to >= from && to <= from + n) return;
    const most = axis === "r" ? max.rows + 1 : max.cols;
    const g = grow(now.current, axis === "r" ? Math.min(most, Math.max(from + n, to)) : 1, axis === "c" ? Math.min(most, Math.max(from + n, to)) : 1);
    if (axis === "c" && hide) setHide({});
    emit((axis === "r" ? moveRows : moveCols)(g, from, n, to));
    const at = to > from ? to - n : to;
    if (axis === "r") select({ r: at, c: 0 }, { r: at + n - 1, c: nC - 1 });
    else select({ r: 0, c: at }, { r: nR - 1, c: at + n - 1 });
    focus();
  };
  // One drag: follows the mouse, scrolls near the edges, Esc stops it.
  const track = (onMove: (x: number, y: number) => void, onEnd: (ok: boolean) => void) => {
    let x = -1, y = -1, frame = 0;
    const tick2 = () => {
      const box = scroll.current;
      if (box && x >= 0) {
        const q = box.getBoundingClientRect();
        const dx = x < q.left + RN + 24 ? -9 : x > q.right - 28 ? 9 : 0, dy = y < q.top + 48 ? -9 : y > q.bottom - 28 ? 9 : 0;
        const was = [box.scrollLeft, box.scrollTop];
        if (dx) box.scrollLeft += dx;
        if (dy) box.scrollTop += dy;
        if (was[0] !== box.scrollLeft || was[1] !== box.scrollTop) onMove(x, y);
      }
      frame = requestAnimationFrame(tick2);
    };
    const go = (e: PointerEvent) => { x = e.clientX; y = e.clientY; onMove(x, y); };
    const stop = (ok: boolean) => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", go);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", no);
      window.removeEventListener("keydown", esc, true);
      onEnd(ok);
    };
    const up = () => stop(true), no = () => stop(false);
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); stop(false); } };
    window.addEventListener("pointermove", go);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", no);
    window.addEventListener("keydown", esc, true);
    frame = requestAnimationFrame(tick2);
  };
  // The cell under a point; past the grid's edge it's the nearest one in sight.
  const under = (x: number, y: number): At | null => {
    const q = scroll.current?.getBoundingClientRect();
    if (!q) return null;
    const head = scroll.current!.querySelector<HTMLElement>("thead")?.offsetHeight ?? 26;
    return hit(document.elementFromPoint(Math.max(q.left + RN + 3, Math.min(q.right - 20, x)), Math.max(q.top + head + 3, Math.min(q.bottom - 20, y))));
  };
  const dragLine = (axis: "r" | "c", clicked: number) => {
    const from = axis === "r" ? b.r1 : b.c1, n = axis === "r" ? b.r2 - b.r1 + 1 : b.c2 - b.c1 + 1;
    let to = -1;
    track((x, y) => {
      const at = under(x, y), td = at && scroll.current?.querySelector(`[data-k="${at.r}:${at.c}"]`)?.getBoundingClientRect();
      if (!at || !td) return;
      if (to < 0 && (axis === "r" ? at.r === clicked : at.c === clicked)) return;
      to = axis === "r" ? Math.max(1, at.r + (y > td.top + td.height / 2 ? 1 : 0)) : at.c + (x > td.left + td.width / 2 ? 1 : 0);
      setDrop({ axis, at: to });
    }, (ok) => {
      setDrop(null);
      if (to >= 0) { if (ok) moveTo(axis, from, n, to); }
      else if (ok) { if (axis === "r") select({ r: clicked, c: 0 }, { r: clicked, c: nC - 1 }); else select({ r: 0, c: clicked }, { r: nR - 1, c: clicked }); }
    });
  };

  // ---- dragging the corner to fill ----------------------------------------------
  const fillInto = (to: Box) => {
    commit();
    const from = trim(b), rows = inBox(from), down = to.r1 !== from.r1 || to.r2 !== from.r2;
    if (!rows.length) return;
    const src = now.current;
    const line = Array.from({ length: from.c2 - from.c1 + 1 }, (_, i) => from.c1 + i);
    const lines: { cells: At[]; into: { i: number; at: At }[] }[] = down
      ? line.map((c) => ({ cells: rows.map((r) => ({ r, c })), into: [...visible.filter((r) => r > from.r2 && r <= to.r2).map((r, i) => ({ i: rows.length + i, at: { r, c } })), ...visible.filter((r) => r < from.r1 && r >= Math.max(1, to.r1)).reverse().map((r, i) => ({ i: -1 - i, at: { r, c } }))] }))
      : rows.map((r) => ({ cells: line.map((c) => ({ r, c })), into: [...Array.from({ length: Math.max(0, to.c2 - from.c2) }, (_, i) => ({ i: line.length + i, at: { r, c: from.c2 + 1 + i } })), ...Array.from({ length: Math.max(0, from.c1 - to.c1) }, (_, i) => ({ i: -1 - i, at: { r, c: from.c1 - 1 - i } }))] }));
    const list = lines.flatMap(({ cells, into }) => {
      const words = cells.map((x) => src.m[x.r]?.[x.c] ?? ""), plainWords = !words.some(isFormula);
      return into.map(({ i, at }) => {
        const k = ((i % cells.length) + cells.length) % cells.length, o = cells[k]!, w = words[k]!;
        return { ...at, t: isFormula(w) ? moveRefs(w, at.r - o.r, at.c - o.c) : plainWords ? fillValue(words, i) : w, f: src.c[`${o.r}:${o.c}`] ?? null };
      });
    });
    if (!list.length) return;
    emit(put(src, list));
    select({ r: Math.max(from.r1 ? 1 : 0, to.r1), c: to.c1 }, { r: to.r2, c: to.c2 });
    focus();
  };
  const dragFill = () => {
    const from = trim(b);
    let to: Box | null = null;
    track((x, y) => {
      const at = under(x, y);
      if (!at) return;
      const dr = at.r > from.r2 ? at.r - from.r2 : at.r < from.r1 ? at.r - from.r1 : 0, dc = at.c > from.c2 ? at.c - from.c2 : at.c < from.c1 ? at.c - from.c1 : 0;
      to = !dr && !dc ? null : Math.abs(dr) >= Math.abs(dc) ? { ...from, r1: Math.min(from.r1, at.r), r2: Math.max(from.r2, at.r) } : { ...from, c1: Math.min(from.c1, at.c), c2: Math.max(from.c2, at.c) };
      setFillTo(to);
    }, (ok) => { setFillTo(null); if (ok && to) fillInto(to); });
  };
  // A double click on the corner fills down as far as the column beside it goes.
  const fillDown = () => {
    const from = trim(b);
    const deep = (c: number) => { let r = from.r2; while (c >= 0 && vals[r + 1]?.[c]) r++; return r; };
    const r2 = Math.max(deep(from.c1 - 1), from.c1 > 0 && deep(from.c1 - 1) > from.r2 ? 0 : deep(from.c2 + 1));
    if (r2 > from.r2) fillInto({ ...from, r2 });
  };

  // ---- checkboxes and dropdowns --------------------------------------------------
  // Picked whole columns take the empty rows in sight too, so the next rows are ready.
  const targets = () => { const t = { ...trim(b), ...(allRows ? { r2: Math.min(nR - 1, max.rows) } : {}) }; return inBox(t).filter((r) => r > 0).flatMap((r) => Array.from({ length: t.c2 - t.c1 + 1 }, (_, i) => ({ r, c: t.c1 + i }))); };
  const isOn = (r: number, c: number) => (vals[r]?.[c] ?? "") === "TRUE";
  const boxes = () => {
    commit();
    const list = targets();
    if (!list.length) return void toast("Row 1 holds the column names. Pick cells below it.");
    if (list.every(({ r, c }) => fmtAt(r, c).cb)) return void emit(put(now.current, list.map(({ r, c }) => { const f = { ...fmtAt(r, c) }; delete f.cb; const t = now.current.m[r]?.[c] ?? ""; return { r, c, f: Object.keys(f).length ? f : null, ...(t === "TRUE" || t === "FALSE" ? { t: "" } : {}) }; })));
    let kept = 0;
    const next = list.flatMap(({ r, c }) => {
      const t = now.current.m[r]?.[c] ?? "", f = { ...fmtAt(r, c), cb: 1 as const };
      delete (f as CellFmt).dd;
      if (isFormula(t)) return [{ r, c, f }];
      if (!YES.test(t.trim()) && !NO.test(t.trim())) { kept++; return []; }
      return [{ r, c, f, t: YES.test(t.trim()) ? "TRUE" : "FALSE" }];
    });
    if (next.length) emit(put(now.current, next));
    if (kept) toast(`${kept} cell${kept === 1 ? " has" : "s have"} words in ${kept === 1 ? "it" : "them"} and stayed as ${kept === 1 ? "it was" : "they were"}.`);
    focus();
  };
  const tick1 = (list: At[]) => {
    const own = list.filter(({ r, c }) => fmtAt(r, c).cb && !isFormula(now.current.m[r]?.[c] ?? ""));
    if (!own.length) return false;
    const to = own.every(({ r, c }) => isOn(r, c)) ? "FALSE" : "TRUE";
    emit(put(now.current, own.map((x) => ({ ...x, t: to }))));
    return true;
  };
  const listOf = (r: number, c: number) => { const i = fmtAt(r, c).dd; return i === undefined ? null : now.current.o?.[i] ?? []; };
  const openList = (at: At) => {
    const q = scroll.current?.querySelector(`[data-k="${at.r}:${at.c}"]`)?.getBoundingClientRect();
    if (q) setPop({ kind: "dd", x: q.left, y: q.bottom + 2 });
  };
  const saveList = () => {
    const choices = cleanChoices((lists ?? "").split("\n")), cells = targets();
    if (!choices.length) return void toast("Add at least one choice.", { error: true });
    if (!cells.length) return void toast("Row 1 holds the column names. Pick cells below it.", { error: true });
    const x = listFor(now.current, choices);
    if (!x) return void toast("This sheet has too many different dropdowns.", { error: true });
    const was = now.current;
    emit(put(x[0], cells.map(({ r, c }) => { const f: CellFmt = { ...fmtAt(r, c), dd: x[1] }; delete f.cb; return { r, c, f }; })), was);
    setLists(null);
    focus();
  };
  const dropList = () => { setFmt((x) => ({ ...x, dd: undefined })); setLists(null); };

  // ---- find and replace ------------------------------------------------------------
  const hits = useMemo(() => {
    const q = find?.q ?? "";
    if (!q) return [];
    const has = (t: string) => (find!.exact ? t.includes(q) : t.toLowerCase().includes(q.toLowerCase()));
    return visible.flatMap((r) => (r < R ? Array.from({ length: C }, (_, c) => ({ r, c })).filter(({ c }) => { const f = s.c[`${r}:${c}`], t = vals[r]?.[c] ?? ""; return !!t && !f?.cb && (has(show(t, f)) || has(s.m[r]![c]!)); }) : []));
  }, [find, vals, s, visible, R, C]);
  const hitSet = useMemo(() => { if (!hits.length) return null; const m = new Map<number, string>(); for (const x of hits) m.set(x.r, `${m.get(x.r) ?? ","}${x.c},`); return m; }, [hits]);
  const hitAt = hits.findIndex((x) => x.r === cur.r && x.c === cur.c);
  const nextHit = (d: 1 | -1) => {
    if (!hits.length) return;
    const after = hits.findIndex((x) => x.r > cur.r || (x.r === cur.r && x.c > cur.c));
    const i = hitAt >= 0 ? hitAt + d : d > 0 ? (after < 0 ? 0 : after) : (after < 0 ? hits.length : after) - 1;
    select(hits[(i + hits.length) % hits.length]!);
    setOn(true);
  };
  const swap = (list: At[]) => {
    if (!find?.q) return 0;
    const re = new RegExp(find.q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), find.exact ? "g" : "gi");
    const next = list.flatMap(({ r, c }) => { const t = now.current.m[r]?.[c] ?? ""; if (isFormula(t)) return []; const y = t.replace(re, () => find.to); return y === t ? [] : [{ r, c, t: y }]; });
    if (next.length) emit(put(now.current, next));
    return next.length;
  };
  const replaceOne = () => { if (hitAt < 0) return nextHit(1); if (!swap([hits[hitAt]!])) toast("This cell is a formula or a formatted number. Change it by typing in it."); nextHit(1); };
  const replaceAll = () => { const n = swap(hits), left = hits.length - n; toast(n ? `Replaced in ${n} cell${n === 1 ? "" : "s"}.${left ? ` ${left} with a formula or a formatted number stayed as ${left === 1 ? "it was" : "they were"}.` : ""}` : "Nothing was replaced."); };
  const openFind = (replace: boolean) => { commit(); setFind({ q: find?.q ?? "", to: find?.to ?? "", exact: find?.exact ?? false, replace: replace && edit }); requestAnimationFrame(() => { const el = wrap.current?.querySelector<HTMLInputElement>("[data-find]"); el?.focus(); el?.select(); }); };

  const sort = (down: boolean, col = cur.c) => {
    commit();
    const part = b.r1 >= 1 && b.r2 > b.r1 && b.r2 < R;
    const from = part ? b.r1 : 1, to = part ? b.r2 : now.current.m.length - 1;
    if (to <= from || col >= C) return void toast("Nothing to sort in this column.");
    emit(sortRows(now.current, from, to, col, down));
    focus();
  };
  const toggleFilter = () => { commit(); setHide(hide ? null : {}); focus(); };
  const startFormula = (fn: string) => { commit(); setEnd(cur); setEd({ text: `=${fn}(`, mode: "edit", before: now.current, point: null }); focus(); };
  const total = (fn: string) => {
    commit();
    const t = trim(b);
    const n = (r: number, c: number) => { const x = vals[r]?.[c] ?? ""; return x !== "" && parseNum(x) !== null; };
    if (t.r2 > t.r1) {
      // A block of numbers: each column's total goes right under it.
      const last = t.r2, from = Math.max(1, t.r1);
      const cols = Array.from({ length: t.c2 - t.c1 + 1 }, (_, i) => t.c1 + i).filter((c) => Array.from({ length: last - from + 1 }, (_, i) => from + i).some((r) => n(r, c)));
      let to = last + 1;
      if (cols.every((c) => !now.current.m[last]?.[c])) to = last;
      while (cols.some((c) => now.current.m[to]?.[c])) to++;
      if (!cols.length || to > max.rows) return void toast("Pick some numbers first.");
      emit(put(now.current, cols.map((c) => ({ r: to, c, t: `=${fn}(${cellName(from, c)}:${cellName(Math.min(last, to - 1), c)})` }))));
      select({ r: to, c: cols[0]! }, { r: to, c: cols[cols.length - 1]! });
    } else if (t.c2 > t.c1) {
      const to = t.c2 + 1;
      if (to >= max.cols) return void toast("There’s no room to the right.");
      emit(put(now.current, [{ r: cur.r, c: to, t: `=${fn}(${cellName(t.r1, t.c1)}:${cellName(t.r1, t.c2)})` }]));
      select({ r: cur.r, c: to });
    } else {
      // One cell: the numbers right above it, or to its left.
      let a = cur.r, l = cur.c;
      while (a > 1 && n(a - 1, cur.c)) a--;
      while (l > 0 && n(cur.r, l - 1)) l--;
      const range = a < cur.r ? `${cellName(a, cur.c)}:${cellName(cur.r - 1, cur.c)}` : l < cur.c ? `${cellName(cur.r, l)}:${cellName(cur.r, cur.c - 1)}` : "";
      setEd({ text: `=${fn}(${range})`, mode: "edit", before: now.current, point: range ? { start: fn.length + 2, end: fn.length + 2 + range.length, from: cur } : null });
    }
    focus();
  };
  const fill = (down: boolean) => {
    const t = trim(b), rows = inBox(t);
    if (down ? rows.length < 2 : t.c2 === t.c1) return;
    const list = down
      ? rows.slice(1).flatMap((r) => Array.from({ length: t.c2 - t.c1 + 1 }, (_, i) => ({ r, c: t.c1 + i, fr: rows[0]!, fc: t.c1 + i })))
      : rows.flatMap((r) => Array.from({ length: t.c2 - t.c1 }, (_, i) => ({ r, c: t.c1 + 1 + i, fr: r, fc: t.c1 })));
    emit(put(now.current, list.map(({ r, c, fr, fc }) => { const x = now.current.m[fr]?.[fc] ?? ""; return { r, c, t: isFormula(x) ? moveRefs(x, r - fr, c - fc) : x, f: now.current.c[`${fr}:${fc}`] ?? null }; })));
  };

  // ---- copy and paste ---------------------------------------------------------
  const copy = (e: React.ClipboardEvent, cut: boolean) => {
    if (edRef.current) return;
    e.preventDefault();
    const t = trim(b), rows = inBox(t).filter((r) => r < Math.max(R, t.r1 + 1));
    const cols = Array.from({ length: t.c2 - t.c1 + 1 }, (_, i) => t.c1 + i);
    const out = rows.map((r) => cols.map((c) => show(vals[r]?.[c] ?? "", s.c[`${r}:${c}`])));
    const text = toTsv(out);
    const esc = (x: string) => x.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\n/g, "<br>");
    const html = `<table>${rows.map((r, i) => `<tr>${cols.map((c, j) => { const st = cellStyle(s.c[`${r}:${c}`], vals[r]?.[c] ?? "", true, r === 0); return `<td style="${Object.entries(st).map(([k, v]) => `${k.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}:${v}`).join(";")}">${esc(out[i]![j]!)}</td>`; }).join("")}</tr>`).join("")}</table>`;
    e.clipboardData.setData("text/plain", text);
    e.clipboardData.setData("text/html", html);
    clip = { text: text.trim(), cut, lists: s.o ?? [], rows: rows.map((r) => cols.map((c) => ({ m: s.m[r]?.[c] ?? "", f: s.c[`${r}:${c}`], r, c }))) };
    if (cut && edit) emit(put(now.current, cellsIn(b).map((x) => ({ ...x, t: "", f: null }))));
  };
  const paste = (e: React.ClipboardEvent) => {
    if (edRef.current) return;
    e.preventDefault();
    if (!edit) return;
    const text = e.clipboardData.getData("text/plain").replace(/\r\n?/g, "\n");
    if (!text) return;
    const mine = clip && clip.text === text.trim() ? clip : null;
    const src = mine ? mine.rows.map((row) => row.map((x) => ({ t: x.m, f: x.f ?? null, r: x.r, c: x.c }))) : fromTsv(text).map((row) => row.map((t) => ({ t, f: undefined, r: -1, c: -1 })));
    // Onto more cells than were copied: repeat it, like Excel.
    const t = trim(b), rows = inBox(t);
    const h = src.length, w = Math.max(...src.map((x) => x.length));
    const high = rows.length % h === 0 ? Math.max(h, rows.length) : h, wide = (t.c2 - t.c1 + 1) % w === 0 ? Math.max(w, t.c2 - t.c1 + 1) : w;
    const down = visible.filter((r) => r >= b.r1);
    while (down.length < high) down.push((down[down.length - 1] ?? nR - 1) + 1);
    const list: { r: number; c: number; t: string; f?: CellFmt | null }[] = [];
    let cutOff = false;
    for (let i = 0; i < high; i++)
      for (let j = 0; j < wide; j++) {
        const x = src[i % h]![j % w];
        const r = down[i]!, c = b.c1 + j;
        if (!x) continue;
        if (r > max.rows || c >= max.cols || (!isFormula(x.t) && x.t.length > (r ? max.cell : max.head))) cutOff = true;
        if (r > max.rows || c >= max.cols) continue;
        list.push({ r, c, t: isFormula(x.t) && x.r >= 0 && !mine!.cut ? moveRefs(x.t, r - x.r, c - x.c) : isFormula(x.t) ? upper(x.t) : x.t, f: x.f });
      }
    if (!list.length) return;
    // A dropdown copied from another sheet brings its choices along.
    const was = now.current;
    let base = was;
    for (const x of list) {
      if (!mine || x.f?.dd === undefined) continue;
      const found = listFor(base, mine.lists[x.f.dd] ?? []);
      if (found) { base = found[0]; x.f = { ...x.f, dd: found[1] }; } else { x.f = { ...x.f }; delete x.f.dd; }
      if (!base.c[`${x.r}:${x.c}`]) base = { ...base, c: { ...base.c, [`${x.r}:${x.c}`]: x.f } }; // so its list counts as used
    }
    emit(put(base, list), was);
    select({ r: b.r1, c: b.c1 }, { r: down[high - 1]!, c: Math.min(max.cols, b.c1 + wide) - 1 });
    if (cutOff) toast("Some of it didn’t fit in this sheet.", { error: true });
    if (mine?.cut) clip = null;
  };

  // ---- keys -------------------------------------------------------------------
  const onKey = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    const ctrl = e.metaKey || e.ctrlKey;
    const k = e.key.toLowerCase();
    const did = (fn?: () => void) => { e.preventDefault(); e.stopPropagation(); fn?.(); };
    const cell = edRef.current;
    if (k === "escape") {
      if (cell) return did(() => { cancel(); focus(); });
      leave.current = true;
      setEnd(cur);
      return;
    }
    if (k === "tab") {
      if (leave.current) return void (leave.current = false);
      if (cell) commit();
      if (along(e.shiftKey ? -1 : 1)) did(focus);
      return;
    }
    leave.current = false;
    if (ctrl && k === "/") return did(() => setHelp(true));
    if (ctrl && k === "f" && !e.altKey) return did(() => openFind(e.shiftKey));
    if (edit && ((e.ctrlKey && k === "h") || (ctrl && e.shiftKey && k === "h"))) return did(() => openFind(true));
    if (cell) {
      if (k === "enter" && e.altKey && cell.mode !== "bar") {
        const t = ta.current!;
        return did(() => { const at = t.selectionStart; type(`${cell.text.slice(0, at)}\n${cell.text.slice(t.selectionEnd)}`); requestAnimationFrame(() => t.setSelectionRange(at + 1, at + 1)); });
      }
      if (k === "enter") return did(() => { commit(); move(e.shiftKey ? -1 : 1, 0); focus(); });
      if (cell.mode === "type" && !isFormula(cell.text) && k.startsWith("arrow") && !e.shiftKey && !ctrl) return did(() => { commit(); move(k === "arrowup" ? -1 : k === "arrowdown" ? 1 : 0, k === "arrowleft" ? -1 : k === "arrowright" ? 1 : 0); });
      if (ctrl && (k === "b" || k === "i" || k === "u")) return did(() => toggle(k));
      return;
    }
    if (edit && e.altKey && !e.shiftKey && (k === "arrowup" || k === "arrowdown") && allCols && !allRows) return did(() => (k === "arrowup" ? moveTo("r", b.r1, b.r2 - b.r1 + 1, b.r1 - 1) : moveTo("r", b.r1, b.r2 - b.r1 + 1, b.r2 + 2)));
    if (edit && e.altKey && !e.shiftKey && (k === "arrowleft" || k === "arrowright") && allRows && !allCols) return did(() => { if (k === "arrowright" || b.c1 > 0) moveTo("c", b.c1, b.c2 - b.c1 + 1, k === "arrowleft" ? b.c1 - 1 : b.c2 + 2); });
    if (k.startsWith("arrow") && !(edit && e.altKey && k === "arrowdown" && listOf(cur.r, cur.c))) return did(() => move(k === "arrowup" ? -1 : k === "arrowdown" ? 1 : 0, k === "arrowleft" ? -1 : k === "arrowright" ? 1 : 0, e.shiftKey, ctrl));
    if (edit && !e.shiftKey && !ctrl && listOf(cur.r, cur.c) && (k === "enter" || (e.altKey && k === "arrowdown"))) return did(() => openList(cur));
    if (k === "enter") return did(() => move(e.shiftKey ? -1 : 1, 0));
    if (k === "home") return did(() => (ctrl ? select({ r: 0, c: 0 }) : select({ r: cur.r, c: 0 })));
    if (k === "end") return did(() => (ctrl ? select({ r: Math.max(0, R - 1), c: Math.max(0, C - 1) }) : select({ r: cur.r, c: Math.max(0, C - 1) })));
    if (k === "pagedown" || k === "pageup") return did(() => move(k === "pagedown" ? 15 : -15, 0, e.shiftKey));
    if (ctrl && k === "a") return did(() => select({ r: 0, c: 0 }, { r: Math.max(0, R - 1), c: Math.max(0, C - 1) }));
    if (ctrl && (k === "c" || k === "x")) {
      // Something has to be picked for the browser to copy; the copy itself is written above.
      const t = ta.current!;
      t.value = " ";
      t.select();
      setTimeout(() => { if (!edRef.current) t.value = ""; }, 0);
      return;
    }
    if (!edit) return;
    if (k === "f2") return did(() => start(now.current.m[cur.r]?.[cur.c] ?? "", "edit"));
    if (k === "delete" || k === "backspace") return did(clear);
    if (k === " " && !ctrl && tick1(cellsIn(b))) return did();
    if (e.altKey && (e.code === "Equal" || k === "=")) return did(() => total("SUM"));
    if (!ctrl) return;
    if (k === "z") return did(e.shiftKey ? doRedo : doUndo);
    if (k === "y") return did(doRedo);
    if (e.shiftKey && k === "x") return did(() => toggle("s"));
    if (e.shiftKey && k === "l") return did(toggleFilter);
    if (e.shiftKey && e.code === "Digit1") return did(() => setFmt((f) => ({ ...f, nf: "n" })));
    if (e.shiftKey && e.code === "Digit3") return did(() => setFmt((f) => ({ ...f, nf: "d" })));
    if (e.shiftKey && e.code === "Digit4") return did(() => setFmt((f) => ({ ...f, nf: "u" })));
    if (e.shiftKey && e.code === "Digit5") return did(() => setFmt((f) => ({ ...f, nf: "p" })));
    if (k === "b" || k === "i" || k === "u") return did(() => toggle(k));
    if (k === "\\") return did(() => plain());
    if (k === "d") return did(() => fill(true));
    if (k === "r" && !e.shiftKey && b.c2 > b.c1) return did(() => fill(false));
  };

  // ---- mouse and touch --------------------------------------------------------
  const hit = (t: EventTarget | Element | null): At | null => {
    const k = (t as Element | null)?.closest?.<HTMLElement>("[data-k]")?.dataset.k;
    if (!k) return null;
    const [r, c] = k.split(":").map(Number) as [number, number];
    return { r, c };
  };
  const onDown = (e: React.MouseEvent) => {
    const el = e.target as HTMLElement;
    if (el === ta.current || el.closest("[data-keep]")) return;
    const ch = el.closest<HTMLElement>("[data-col]"), rh = el.closest<HTMLElement>("[data-row]");
    const at = hit(el);
    if (!at && !ch && !rh && !el.closest("[data-all]")) return;
    e.preventDefault();
    if (at && edit && e.button === 0 && el.closest("[data-chk]")) { commit(); select(at); focus(); tick1([at]); return; }
    if (at && edit && e.button === 0 && el.closest("[data-dd]")) { commit(); select(at); focus(); openList(at); return; }
    // Whole rows or columns already picked: hold their number or letter and drag to move them.
    if (edit && !touch.current && e.button === 0 && !e.shiftKey && on) {
      const c = ch && allRows && !allCols ? Number(ch.dataset.col) : -1, r = rh && allCols && !allRows ? Number(rh.dataset.row) : -1;
      if (c >= b.c1 && c <= b.c2) { commit(); return dragLine("c", c); }
      if (r >= b.r1 && r <= b.r2) { commit(); return dragLine("r", r); }
    }
    if (e.button === 2 && ((ch && allRows && Number(ch.dataset.col) >= b.c1 && Number(ch.dataset.col) <= b.c2) || (rh && allCols && Number(rh.dataset.row) >= b.r1 && Number(rh.dataset.row) <= b.r2))) return;
    if (e.button === 2 && at && at.r >= b.r1 && at.r <= b.r2 && at.c >= b.c1 && at.c <= b.c2) return;
    if (at && canPoint()) { point(at, at); drag.current = "point"; return; }
    const again = touch.current && on && at && at.r === cur.r && at.c === cur.c && !ed;
    commit();
    if (at) {
      if (e.shiftKey) setEnd(at);
      else select(at);
      if (!touch.current) drag.current = "cells";
    } else if (ch) {
      const c = Number(ch.dataset.col);
      if (e.shiftKey) { setCur({ r: 0, c: cur.c }); setEnd({ r: nR - 1, c }); } else select({ r: 0, c }, { r: nR - 1, c });
      if (!touch.current) drag.current = "cols";
    } else if (rh) {
      const r = Number(rh.dataset.row);
      if (e.shiftKey) { setCur({ r: cur.r, c: 0 }); setEnd({ r, c: nC - 1 }); } else select({ r, c: 0 }, { r, c: nC - 1 });
      if (!touch.current) drag.current = "rows";
    } else select({ r: 0, c: 0 }, { r: Math.max(0, R - 1), c: Math.max(0, C - 1) });
    focus();
    if (again && edit) start(now.current.m[at.r]?.[at.c] ?? "", "edit");
  };
  const onOver = (e: React.MouseEvent) => {
    if (!drag.current) return;
    if (!(e.buttons & 1)) return void (drag.current = null);
    const at = hit(e.target);
    if (drag.current === "cols") { const c = (e.target as HTMLElement).closest<HTMLElement>("[data-col]")?.dataset.col ?? at?.c; if (c !== undefined) setEnd({ r: nR - 1, c: Number(c) }); }
    else if (drag.current === "rows") { const r = (e.target as HTMLElement).closest<HTMLElement>("[data-row]")?.dataset.row ?? at?.r; if (r !== undefined) setEnd({ r: Number(r), c: nC - 1 }); }
    else if (at && drag.current === "point" && edRef.current?.point) point(at, at);
    else if (at) setEnd(at);
  };
  useEffect(() => {
    const up = () => { drag.current = null; };
    window.addEventListener("mouseup", up);
    return () => window.removeEventListener("mouseup", up);
  }, []);
  const resize = (e: React.PointerEvent, axis: "w" | "h", i: number) => {
    e.preventDefault();
    e.stopPropagation();
    const el = e.currentTarget as HTMLElement;
    const th = el.parentElement!;
    const from = axis === "w" ? e.clientX : e.clientY, was = axis === "w" ? th.offsetWidth : th.offsetHeight;
    el.setPointerCapture(e.pointerId);
    let px = was;
    el.onpointermove = (m) => { px = Math.round(Math.max(axis === "w" ? 40 : 24, Math.min(axis === "w" ? 600 : 400, was + (axis === "w" ? m.clientX : m.clientY) - from))); setSize({ axis, i, px }); };
    el.onpointerup = el.onpointercancel = () => {
      el.onpointermove = el.onpointerup = el.onpointercancel = null;
      setSize(null);
      if (px === was) return;
      const g = grow(now.current, axis === "h" ? i + 1 : 1, axis === "w" ? i + 1 : 1);
      emit({ ...g, [axis]: { ...g[axis], [i]: px } });
    };
  };
  const autofit = (c: number) => {
    const long = Math.max(4, ...vals.map((r, i) => Math.max(...show(r[c] ?? "", s.c[`${i}:${c}`]).split("\n").map((x) => x.length))));
    const g = grow(now.current, 1, c + 1);
    emit({ ...g, w: { ...g.w, [c]: Math.min(420, Math.round(long * 7.6 + 22)) } });
  };
  // Phones: the round corner of the picked cells drags to pick more.
  const onKnob = (e: React.PointerEvent) => {
    e.preventDefault();
    if (e.pointerType === "mouse") return void (edit && e.button === 0 && dragFill());
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    el.onpointermove = (m) => { el.style.pointerEvents = "none"; const at = hit(document.elementFromPoint(m.clientX, m.clientY)); el.style.pointerEvents = ""; if (at) setEnd(at); };
    el.onpointerup = el.onpointercancel = () => { el.onpointermove = el.onpointerup = el.onpointercancel = null; };
  };

  // ---- the toolbar ------------------------------------------------------------
  const f = s.c[`${cur.r}:${cur.c}`] ?? {};
  const raw = s.m[cur.r]?.[cur.c] ?? "";
  const nums = useMemo(() => {
    if (b.r1 === b.r2 && b.c1 === b.c2) return null;
    const xs: number[] = [];
    let filled = 0;
    for (const r of visible) if (r >= b.r1 && r <= b.r2) for (let c = b.c1; c <= b.c2; c++) { const t = vals[r]?.[c]; if (t) { filled++; const n = parseNum(t); if (n !== null) xs.push(n); } }
    return { filled, n: xs.length, sum: xs.reduce((a, x) => a + x, 0) };
  }, [vals, visible, b.r1, b.r2, b.c1, b.c2]);
  const say = (n: number) => Number(n.toPrecision(10)).toLocaleString("en-US", { maximumFractionDigits: 4 });
  const open = (kind: string, el: HTMLElement) => { const r = el.getBoundingClientRect(); setPop(pop?.kind === kind ? null : { kind, x: r.left, y: r.bottom + 4 }); };
  const pick = (fn: () => void) => () => { setPop(null); fn(); };
  const item = (text: string, fn: () => void, keys?: string) => <button type="button" role="menuitem" onClick={pick(fn)}>{text}{keys && <kbd>{key(keys)}</kbd>}</button>;
  const swatches = (list: Record<string, [string, string]>, k: "tc" | "bg", none: string) => (
    <div className="sh-sw" role="group" aria-label={k === "tc" ? "Text Color" : "Fill Color"}>
      <button type="button" className="sh-none" onClick={pick(() => setFmt((x) => ({ ...x, [k]: undefined })))}>{none}</button>
      {Object.entries(list).map(([id, [name, hex]]) => <button key={id} type="button" className="sh-dot" style={{ background: hex }} aria-label={name} title={name} aria-pressed={f[k] === id} onClick={pick(() => setFmt((x) => ({ ...x, [k]: id })))} />)}
    </div>
  );
  const dec = (d: number) => setFmt((x) => ({ ...x, nf: x.nf && x.nf !== "d" ? x.nf : "n", d: Math.max(0, Math.min(6, (x.nf && x.nf !== "d" ? decimalsOf(x) : 2) + d)) }));
  const sec = (n: number) => `${n} ${n === 1 ? "Row" : "Rows"}`, sco = (n: number) => `${n} ${n === 1 ? "Column" : "Columns"}`;
  const nr = Math.min(b.r2, nR - 1) - b.r1 + 1, nc = b.c2 - b.c1 + 1;
  const rowsCols = (
    <>
      {!allRows && <>
        {item(`Insert ${sec(nr)} Above`, () => addRows(false))}
        {item(`Insert ${sec(nr)} Below`, () => addRows(true))}
      </>}
      {!allCols && <>
        {item(`Insert ${sco(nc)} Left`, () => addCols(false))}
        {item(`Insert ${sco(nc)} Right`, () => addCols(true))}
      </>}
      <hr />
      {!allRows && !filtered && b.r1 > 1 && item(nr === 1 ? "Move Row Up" : "Move Rows Up", () => moveTo("r", b.r1, nr, b.r1 - 1), allCols ? "Alt+↑" : undefined)}
      {!allRows && !filtered && b.r1 > 0 && b.r2 < R - 1 && item(nr === 1 ? "Move Row Down" : "Move Rows Down", () => moveTo("r", b.r1, nr, b.r2 + 2), allCols ? "Alt+↓" : undefined)}
      {!allCols && b.c1 > 0 && item(nc === 1 ? "Move Column Left" : "Move Columns Left", () => moveTo("c", b.c1, nc, b.c1 - 1), allRows ? "Alt+←" : undefined)}
      {!allCols && b.c2 < C - 1 && item(nc === 1 ? "Move Column Right" : "Move Columns Right", () => moveTo("c", b.c1, nc, b.c2 + 2), allRows ? "Alt+→" : undefined)}
      <hr />
      {!allRows && item(`Delete ${sec(nr)}`, dropRows)}
      {!allCols && item(`Delete ${sco(nc)}`, dropCols)}
    </>
  );
  const hint = ed && isFormula(`${ed.text} `) ? HINTS[/([A-Z]+)\([^()]*$/i.exec(ed.text)?.[1]?.toUpperCase() ?? ""] : undefined;
  const lister = () => { commit(); setLists((listOf(cur.r, cur.c) ?? []).join("\n")); };
  const alignIs = f.al ?? alignOf(vals[cur.r]?.[cur.c] ?? "", f);
  const colW = (c: number) => (size?.axis === "w" && size.i === c ? size.px : s.w[c] ?? W);
  const widths = Array.from({ length: nC }, (_, c) => colW(c));
  const filterOn = (c: number) => !!hide?.[c]?.length;

  if (!edit && !C) return <p className="sh-empty">This sheet is empty.</p>;
  return (
    <div
      data-nocount=""
      className={`sh${edit ? "" : " ro"}`}
      ref={wrap}
      onPointerDownCapture={(e) => { touch.current = e.pointerType === "touch" || e.pointerType === "pen"; }}
      onBlur={(e) => { if (edRef.current && !reopen.current && !wrap.current?.contains(e.relatedTarget as Node | null) && !(e.relatedTarget as Element | null)?.closest?.(".sh-pop")) commit(); }}
    >
      {edit && (
        <PopCtx.Provider value={{ kind: pop?.kind ?? "", open }}>
        <div className="sh-bar" role="toolbar" aria-label="Sheet Tools">
          <Btn label="Undo" keys="Ctrl+Z" off={!undo.current.length && !ed} go={doUndo}><I d="M8 7H15a5 5 0 010 10H9M8 7l4-4M8 7l4 4" /></Btn>
          <Btn label="Redo" keys="Ctrl+Shift+Z" off={!redo.current.length} go={doRedo}><I d="M16 7H9a5 5 0 000 10h6M16 7l-4-4M16 7l-4 4" /></Btn>
          <i />
          <select className="sh-nf" aria-label="Number Format" title="Number Format" value={f.nf ?? ""} onChange={(e) => { const nf = (e.target.value || undefined) as CellFmt["nf"]; setFmt((x) => ({ ...x, nf, d: undefined })); }}>
            <option value="">General</option><option value="n">Number</option><option value="u">Currency</option><option value="p">Percent</option><option value="d">Date</option>
          </select>
          <Btn label="Fewer Decimals" go={() => dec(-1)}><span className="sh-tx">.0</span></Btn>
          <Btn label="More Decimals" go={() => dec(1)}><span className="sh-tx">.00</span></Btn>
          <i />
          <Btn label="Bold" keys="Ctrl+B" on={!!f.b} go={() => toggle("b")}><b>B</b></Btn>
          <Btn label="Italic" keys="Ctrl+I" on={!!f.i} go={() => toggle("i")}><em>I</em></Btn>
          <Btn label="Underline" keys="Ctrl+U" on={!!f.u} go={() => toggle("u")}><u>U</u></Btn>
          <Btn label="Strikethrough" keys="Ctrl+Shift+X" on={!!f.s} go={() => toggle("s")}><s>S</s></Btn>
          <Btn label="Text Color" pop="tc"><span className="sh-a" style={{ borderColor: f.tc ? TEXT_COLORS[f.tc]?.[1] : "currentColor" }}>A</span></Btn>
          <Btn label="Fill Color" pop="bg"><span className="sh-fill" style={{ background: f.bg ? FILL_COLORS[f.bg]?.[1] : undefined }} /></Btn>
          <i />
          <Btn label="Align" pop="al"><I d={alignIs === "r" ? "M4 6h16M10 12h10M6 18h14" : alignIs === "c" ? "M4 6h16M7 12h10M5 18h14" : "M4 6h16M4 12h10M4 18h14"} /></Btn>
          <Btn label="Wrap Text" on={!!f.w} go={() => toggle("w")}><I d="M4 6h16M4 12h13a3 3 0 010 6h-4M15 15l-3 3 3 3M4 18h4" /></Btn>
          <i />
          <Btn label="Checkbox" on={!!f.cb} go={boxes}><I d="M4 4h16v16H4zM8 12l3 3 5-6" /></Btn>
          <Btn label="Dropdown" on={f.dd !== undefined} go={lister}><I d="M3 6h18v12H3zM9 11l3 3 3-3" /></Btn>
          <i />
          <Btn label="Rows and Columns" pop="rc"><I d="M4 5h16v14H4zM4 10h16M10 5v14" /></Btn>
          <Btn label="Sort" pop="so"><I d="M7 5v14M4 16l3 3 3-3M14 6h6M14 12h5M14 18h3" /></Btn>
          <Btn label="Filter" keys="Ctrl+Shift+L" on={!!hide} go={toggleFilter}><I d="M4 5h16l-6 8v6l-4-2v-4z" /></Btn>
          <Btn label="Formulas" pop="fx"><span className="sh-tx">Σ</span></Btn>
          <i />
          <Btn label="Find and Replace" keys="Ctrl+F" on={!!find} go={() => (find ? (setFind(null), focus()) : openFind(true))}><I d="M10.5 4a6.5 6.5 0 100 13 6.5 6.5 0 000-13zM20 20l-4.8-4.8" /></Btn>
          <Btn label="Clear Formatting" keys="Ctrl+\" go={() => plain()}><I d="M6 5h12M12 5l-2 14M5 19h6M15 15l5 5M20 15l-5 5" /></Btn>
          <Btn label="Keyboard Shortcuts" keys="Ctrl+/" go={() => setHelp(true)}><I d="M3 7h18v10H3zM7 11h.01M11 11h.01M15 11h.01M8 14h8" /></Btn>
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
          <button type="button" className="sh-btn sh-x" aria-label="Close Find" title="Close" onClick={() => { setFind(null); focus(); }}>×</button>
        </form>
      )}
      <div className="sh-fx">
        <span className="sh-name" aria-hidden="true">{on ? (b.r1 === b.r2 && b.c1 === b.c2 ? cellName(cur.r, cur.c) : `${cellName(b.r1, b.c1)}:${cellName(b.r2, b.c2)}`) : ""}</span>
        <input
          ref={bar}
          aria-label="What’s in the cell"
          placeholder={edit ? "Type here. Start with = for a formula" : ""}
          readOnly={!edit}
          value={ed ? ed.text.replace(/\n/g, " ") : raw.replace(/\n/g, " ")}
          onFocus={() => { setOn(true); if (edit && raw.includes("\n")) { start(raw, "edit"); return; } if (edRef.current) setEd({ ...edRef.current, mode: "bar" }); else start(raw, "bar"); }}
          onChange={(e) => type(e.target.value)}
          onKeyDown={onKey}
        />
      </div>
      <div className="sh-scroll" ref={scroll} onMouseDown={onDown} onMouseOver={onOver} onDoubleClick={(e) => { const at = hit(e.target); if (at && !touch.current && !edRef.current) start(now.current.m[at.r]?.[at.c] ?? "", "edit"); }}
        onContextMenu={(e) => { if (!edit || touch.current || !(hit(e.target) || (e.target as Element).closest("[data-col],[data-row]"))) return; e.preventDefault(); commit(); setPop({ kind: "cx", x: e.clientX, y: e.clientY }); }}>
        <table role="grid" aria-label={label} aria-readonly={!edit} style={{ width: RN + widths.reduce((a, x) => a + x, 0) }}>
          <colgroup><col style={{ width: RN }} />{widths.map((w, c) => <col key={c} style={{ width: w }} />)}</colgroup>
          <thead>
            <tr>
              <th className="sh-corner" data-all="" title="Select All" />
              {widths.map((_, c) => (
                <th key={c} data-col={c} className={c >= b.c1 && c <= b.c2 && on ? `in${edit && allRows && !allCols ? " grab" : ""}` : undefined} title={edit && on && allRows && !allCols && c >= b.c1 && c <= b.c2 ? "Drag to Move" : undefined} scope="col">
                  {colName(c)}
                  {edit && <span className="sh-rc" data-keep="" onPointerDown={(e) => resize(e, "w", c)} onDoubleClick={() => autofit(c)} />}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.map((r) => (
              <Row key={r} r={r} cells={vals[r]} c={s.c} nC={nC} h={size?.axis === "h" && size.i === r ? size.px : s.h[r]}
                c1={on && r >= b.r1 && r <= b.r2 ? b.c1 : -1} c2={on && r >= b.r1 && r <= b.r2 ? b.c2 : -1} at={on && r === cur.r ? cur.c : -1}
                filter={r === 0 && hide && C > 0 ? Array.from({ length: C }, (_, c) => (filterOn(c) ? "1" : "0")).join("") : ""}
                grab={edit && allCols && !allRows && r > 0} hit={hitSet?.get(r) ?? ""}
                resize={edit ? (e) => resize(e, "h", r) : null} onFilter={(c, x, y) => setPop({ kind: "fl", x, y, col: c })} />
            ))}
          </tbody>
        </table>
        <textarea
          data-autosave
          ref={ta}
          className={`sh-ta${ed ? " on" : ""}`}
          style={ed ? { textAlign: f.al === "c" ? "center" : f.al === "r" ? "right" : "left", fontWeight: f.b || cur.r === 0 ? 700 : 400 } : undefined}
          aria-label={`${label}, cell ${cellName(cur.r, cur.c)}${raw ? `, ${show(vals[cur.r]?.[cur.c] ?? "", f)}` : ", empty"}`}
          readOnly={!edit}
          inputMode={ed ? "text" : "none"}
          maxLength={ed ? (cur.r ? max.cell : max.head) : undefined}
          value={ed ? ed.text : ""}
          spellCheck={false}
          autoCapitalize="off"
          rows={1}
          onFocus={() => { setOn(true); if (edRef.current?.mode === "bar") setEd({ ...edRef.current, mode: "edit" }); }}
          onChange={(e) => edit && type(e.target.value)}
          onKeyDown={onKey}
          onCopy={(e) => copy(e, false)}
          onCut={(e) => copy(e, edit)}
          onPaste={paste}
        />
        {on && !ed && <Knob box={trim(b)} scroll={scroll} fill={edit} onDown={onKnob} onDouble={fillDown} />}
        {fillTo && <Ring box={fillTo} scroll={scroll} />}
        {drop && <DropLine at={drop} scroll={scroll} nR={nR} nC={nC} />}
      </div>
      <div className="sh-foot" role="status">
        {hint && <span className="sh-hint">{hint}</span>}
        {filtered && <><span>{visible.filter((r) => r > 0 && r < R).length} of {Math.max(0, R - 1)} rows</span><button type="button" className="sh-link" onClick={() => setHide({})}>Show All</button></>}
        {nums && nums.n > 1 ? <><span>Sum {say(nums.sum)}</span><span>Average {say(nums.sum / nums.n)}</span><span>Count {nums.n}</span></>
          : !filtered && <span>{Math.max(0, R - 1)} row{R === 2 ? "" : "s"}, {C} column{C === 1 ? "" : "s"}</span>}
      </div>
      {pop && (
        <Pop at={pop} onClose={() => { setPop(null); focus(); }}>
          {pop.kind === "tc" && swatches(TEXT_COLORS, "tc", "Automatic")}
          {pop.kind === "bg" && swatches(FILL_COLORS, "bg", "No Fill")}
          {pop.kind === "al" && <>{item("Left", () => setFmt((x) => ({ ...x, al: "l" })))}{item("Center", () => setFmt((x) => ({ ...x, al: "c" })))}{item("Right", () => setFmt((x) => ({ ...x, al: "r" })))}</>}
          {pop.kind === "rc" && rowsCols}
          {pop.kind === "so" && <>{item(`Sort by Column ${colName(cur.c)}, A to Z`, () => sort(false))}{item(`Sort by Column ${colName(cur.c)}, Z to A`, () => sort(true))}</>}
          {pop.kind === "fx" && <>{item("Sum", () => total("SUM"), "Alt+=")}{item("Average", () => total("AVERAGE"))}{item("Count", () => total("COUNT"))}{item("Smallest", () => total("MIN"))}{item("Largest", () => total("MAX"))}<hr />{item("If This, Then That", () => startFormula("IF"), "IF")}{item("Count Cells That Match", () => startFormula("COUNTIF"), "COUNTIF")}{item("Add Cells That Match", () => startFormula("SUMIF"), "SUMIF")}{item("Round", () => startFormula("ROUND"), "ROUND")}<hr />{item("All Formulas", () => setHelp(true))}</>}
          {pop.kind === "dd" && (() => {
            const list = listOf(cur.r, cur.c) ?? [], v = vals[cur.r]?.[cur.c] ?? "";
            const choose = (t: string) => pick(() => { emit(put(now.current, [{ ...cur, t }])); focus(); });
            return <>{list.map((x) => <button key={x} type="button" role="menuitemradio" aria-checked={x === v} onClick={choose(x)}><span>{x}</span>{x === v && <span aria-hidden="true">✓</span>}</button>)}<hr />{v && <button type="button" role="menuitem" onClick={choose("")}>Clear</button>}{item("Edit Choices", lister)}</>;
          })()}
          {pop.kind === "cx" && <>{rowsCols}<hr />{item("Clear Cells", clear)}{item("Clear Formatting", () => plain())}</>}
          {pop.kind === "fl" && pop.col !== undefined && (
            <Filter
              values={[...new Set(vals.slice(1).map((r, i) => show(r[pop.col!] ?? "", s.c[`${i + 1}:${pop.col}`])))].sort((x, y) => x.localeCompare(y, "en", { numeric: true }))}
              off={hide?.[pop.col] ?? []}
              set={(x) => setHide({ ...hide, [pop.col!]: x })}
              sort={(d) => { const c = pop.col!; setPop(null); sort(d, c); }}
            />
          )}
        </Pop>
      )}
      {lists !== null && (
        <Dialog title="Dropdown" onClose={() => { setLists(null); focus(); }} foot={<>{f.dd !== undefined && <button type="button" className="btn btn-ghost btn-sm" onClick={dropList}>Remove Dropdown</button>}<button type="button" className="btn btn-primary btn-sm" onClick={saveList}>Save</button></>}>
          <label className="sh-lists">Choices, one on each line
            <textarea autoFocus rows={7} value={lists} placeholder={"Not Started\nIn Progress\nDone"} onChange={(e) => setLists(e.target.value)} />
          </label>
          <p className="sh-tip">Goes on the cells you picked. Pick a whole column by clicking its letter. Up to {MAX_CHOICES} choices.</p>
        </Dialog>
      )}
      {help && <Shortcuts onClose={() => { setHelp(false); focus(); }} />}
    </div>
  );
}

export const PopCtx = createContext<{ kind: string; open: (kind: string, el: HTMLElement) => void }>({ kind: "", open: () => undefined });
export function Btn(p: { label: string; keys?: string; on?: boolean; off?: boolean; pop?: string; go?: () => void; children: ReactNode }) {
  const x = useContext(PopCtx);
  return (
    <button
      type="button"
      className="sh-btn"
      data-pop={p.pop}
      aria-label={p.label}
      title={p.keys ? `${p.label} (${key(p.keys)})` : p.label}
      aria-pressed={p.on}
      aria-haspopup={p.pop ? "menu" : undefined}
      aria-expanded={p.pop ? x.kind === p.pop : undefined}
      disabled={p.off}
      onMouseDown={(e) => e.preventDefault()}
      onClick={(e) => (p.pop ? x.open(p.pop, e.currentTarget) : p.go?.())}
    >
      {p.children}
      {p.pop && <Chevron dir="down" size={12} />}
    </button>
  );
}
export const I = ({ d }: { d: string }) => <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;

// light: for the copied table, which lands on white paper.
function cellStyle(f: CellFmt | undefined, t: string, light = false, head = false): Record<string, string> {
  const o: Record<string, string> = {};
  if (f?.b || (head && light)) o.fontWeight = "700";
  if (f?.i) o.fontStyle = "italic";
  if (f?.u || f?.s) o.textDecoration = [f.u && "underline", f.s && "line-through"].filter(Boolean).join(" ");
  if (f?.bg) { o.background = FILL_COLORS[f.bg]?.[1] ?? ""; if (!light) o.color = "#1d2a23"; }
  if (f?.tc) { const hex = TEXT_COLORS[f.tc]?.[1] ?? ""; o.color = light || f.bg ? hex : `color-mix(in srgb, ${hex} 70%, var(--ink))`; }
  const al = alignOf(t, f);
  if (al !== "l") o.textAlign = al === "r" ? "right" : "center";
  return o;
}

type RowProps = { r: number; cells?: string[]; c: Record<string, CellFmt>; nC: number; h?: number; c1: number; c2: number; at: number; filter: string; grab: boolean; hit: string; resize: ((e: React.PointerEvent) => void) | null; onFilter: (c: number, x: number, y: number) => void };
const Row = memo(
  function Row({ r, cells, c, nC, h, c1, c2, at, filter, grab, hit, resize, onFilter }: RowProps) {
    return (
      <tr className={r === 0 ? "sh-head" : undefined} style={h ? { height: h } : undefined}>
        <th scope="row" data-row={r} className={c1 >= 0 ? (grab ? "in grab" : "in") : undefined} title={c1 >= 0 && grab ? "Drag to Move" : undefined}>
          {r + 1}
          {resize && <span className="sh-rr" data-keep="" onPointerDown={resize} />}
        </th>
        {Array.from({ length: nC }, (_, j) => {
          const f = c[`${r}:${j}`], t = cells?.[j] ?? "";
          const cls = [f?.w && "wr", j >= c1 && j <= c2 && c1 >= 0 && "sel", j === at && "cur", hit && hit.includes(`,${j},`) && "hit", f?.dd !== undefined && "dd"].filter(Boolean).join(" ");
          return (
            <td key={j} data-k={`${r}:${j}`} role="gridcell" aria-selected={c1 >= 0 && j >= c1 && j <= c2} className={cls || undefined} style={f || t ? cellStyle(f, t) : undefined} title={t.length > 30 ? t : undefined}>
              {f?.cb && (t === "TRUE" || t === "FALSE" || !t) ? <span className={`sh-chk${t === "TRUE" ? " on" : ""}`} data-chk="" role="checkbox" aria-checked={t === "TRUE"} aria-label={t === "TRUE" ? "Ticked" : "Not ticked"}>{t === "TRUE" && <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 6.4 4.8 9 10 3.2" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>}</span>
                : f?.dd !== undefined ? <span className="sh-pick">{t ? <span className="sh-pill">{show(t, f)}</span> : <span />}<span className="sh-dd" data-dd=""><Chevron dir="down" size={12} /></span></span>
                : f?.w || h ? <div className="sh-in" style={h ? { maxHeight: h - 6 } : undefined}>{show(t, f)}</div> : show(t, f)}
              {filter[j] && <button type="button" data-keep="" className={`sh-fb${filter[j] === "1" ? " on" : ""}`} aria-label={`Filter ${t || colName(j)}`} onClick={(e) => { const x = e.currentTarget.getBoundingClientRect(); onFilter(j, x.right - 230, x.bottom + 4); }}><Chevron dir="down" size={13} /></button>}
            </td>
          );
        })}
      </tr>
    );
  },
  (a, z) => a.r === z.r && a.cells === z.cells && a.c === z.c && a.nC === z.nC && a.h === z.h && a.c1 === z.c1 && a.c2 === z.c2 && a.at === z.at && a.filter === z.filter && a.grab === z.grab && a.hit === z.hit && !a.resize === !z.resize,
);

type InScroll = { scroll: React.RefObject<HTMLDivElement | null> };
const cellEl = (scroll: InScroll["scroll"], r: number, c: number) => scroll.current?.querySelector<HTMLElement>(`[data-k="${r}:${c}"]`) ?? null;
// A dashed frame around the cells the corner is being dragged over.
function Ring({ box, scroll }: { box: Box } & InScroll) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const a = cellEl(scroll, box.r1, box.c1), z = cellEl(scroll, box.r2, box.c2), el = ref.current;
    if (!a || !z || !el) return;
    Object.assign(el.style, { left: `${a.offsetLeft}px`, top: `${a.offsetTop}px`, width: `${z.offsetLeft + z.offsetWidth - a.offsetLeft}px`, height: `${z.offsetTop + z.offsetHeight - a.offsetTop}px` });
  });
  return <span ref={ref} className="sh-ring" aria-hidden="true" />;
}
// Where dragged rows or columns will land.
function DropLine({ at, scroll, nR, nC }: { at: { axis: "r" | "c"; at: number }; nR: number; nC: number } & InScroll) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const row = at.axis === "r", last = at.at >= (row ? nR : nC);
    const td = row ? cellEl(scroll, last ? nR - 1 : at.at, 0) : cellEl(scroll, 1, last ? nC - 1 : at.at) ?? cellEl(scroll, 0, last ? nC - 1 : at.at), el = ref.current, table = scroll.current?.querySelector("table");
    if (!td || !el || !table) return;
    Object.assign(el.style, row ? { left: "0", top: `${td.offsetTop + (last ? td.offsetHeight : 0) - 1}px`, width: `${table.offsetWidth}px`, height: "3px" } : { top: "0", left: `${td.offsetLeft + (last ? td.offsetWidth : 0) - 2}px`, height: `${table.offsetHeight}px`, width: "3px" });
  });
  return <span ref={ref} className="sh-line" aria-hidden="true" />;
}
function Knob({ box, scroll, fill, onDown, onDouble }: { box: Box; fill: boolean; onDown: (e: React.PointerEvent) => void; onDouble: () => void } & InScroll) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const td = scroll.current?.querySelector<HTMLElement>(`[data-k="${box.r2}:${box.c2}"]`);
    if (!td || !ref.current) return;
    ref.current.style.left = `${td.offsetLeft + td.offsetWidth}px`;
    ref.current.style.top = `${td.offsetTop + td.offsetHeight}px`;
  });
  return <span ref={ref} className={`sh-knob${fill ? " fill" : ""}`} data-keep="" title={fill ? "Drag to Fill" : undefined} aria-hidden="true" onPointerDown={onDown} onDoubleClick={(e) => { e.stopPropagation(); if (fill) onDouble(); }} />;
}

// A small menu, drawn above everything so the toolbar can scroll sideways on a phone.
export function Pop({ at, onClose, children }: { at: { kind: string; x: number; y: number }; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useLayoutEffect(() => {
    const el = ref.current!;
    el.style.left = `${Math.max(8, Math.min(at.x, window.innerWidth - el.offsetWidth - 8))}px`;
    el.style.top = `${Math.max(8, Math.min(at.y, window.innerHeight - el.offsetHeight - 8))}px`;
  }, [at]);
  useEffect(() => {
    const out = (e: Event) => { const t = e.target as Element; if (!ref.current?.contains(t) && !t.closest?.(`[data-pop="${at.kind}"]`)) close.current(); };
    const esc = (e: KeyboardEvent) => {
      const el = ref.current!;
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close.current(); }
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      const list = [...el.querySelectorAll<HTMLElement>("button, input")];
      const i = list.indexOf(document.activeElement as HTMLElement);
      e.preventDefault();
      e.stopPropagation();
      list[(i + (e.key === "ArrowDown" ? 1 : i < 0 ? 0 : -1) + list.length) % list.length]?.focus();
    };
    const moved = (e: Event) => { if (!ref.current?.contains(e.target as Node)) close.current(); };
    document.addEventListener("pointerdown", out, true);
    document.addEventListener("keydown", esc, true);
    window.addEventListener("resize", moved);
    return () => { document.removeEventListener("pointerdown", out, true); document.removeEventListener("keydown", esc, true); window.removeEventListener("resize", moved); };
  }, [at.kind]);
  return createPortal(<div className="sh-pop" role="menu" ref={ref} onMouseDown={(e) => { if ((e.target as Element).tagName !== "INPUT") e.preventDefault(); }}>{children}</div>, document.body);
}

function Filter({ values, off, set, sort }: { values: string[]; off: string[]; set: (x: string[]) => void; sort: (down: boolean) => void }) {
  const [q, setQ] = useState("");
  const list = values.filter((v) => v.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div className="sh-filter">
      <button type="button" onClick={() => sort(false)}>Sort A to Z</button>
      <button type="button" onClick={() => sort(true)}>Sort Z to A</button>
      <hr />
      <input type="search" placeholder="Search" aria-label="Search the values" value={q} onChange={(e) => setQ(e.target.value)} />
      <label><input type="checkbox" checked={list.every((v) => !off.includes(v))} onChange={(e) => set(e.target.checked ? off.filter((x) => !list.includes(x)) : [...new Set([...off, ...list])])} /> Select All</label>
      <div className="sh-fl">
        {list.slice(0, 300).map((v) => <label key={v}><input type="checkbox" checked={!off.includes(v)} onChange={(e) => set(e.target.checked ? off.filter((x) => x !== v) : [...off, v])} /> {v || "Blank"}</label>)}
      </div>
    </div>
  );
}

function Shortcuts({ onClose }: { onClose: () => void }) {
  const list: [string, string][] = [
    ["Move", "Arrows, Tab, Enter"], ["Pick more cells", "Shift+Arrows"], ["Jump to the edge", "Ctrl+Arrows"], ["Select All", "Ctrl+A"], ["Edit the cell", "F2"], ["New line in a cell", "Alt+Enter"], ["Clear cells", "Delete"],
    ["Copy, cut, paste", "Ctrl+C / X / V"], ["Undo, redo", "Ctrl+Z / Ctrl+Y"], ["Bold, italic, underline", "Ctrl+B / I / U"], ["Strikethrough", "Ctrl+Shift+X"], ["Clear formatting", "Ctrl+\\"],
    ["Number, date, currency, percent", "Ctrl+Shift+1 / 3 / 4 / 5"], ["Fill down, fill right", "Ctrl+D / R"], ["Sum", "Alt+="], ["Filter", "Ctrl+Shift+L"], ["Find, replace", "Ctrl+F / Ctrl+Shift+H"], ["Tick a checkbox", "Space"], ["Open a dropdown", "Enter"], ["Move picked rows", "Alt+↑ / ↓"], ["Move picked columns", "Alt+← / →"], ["Leave the sheet", "Esc, then Tab"],
  ];
  return (
    <Dialog title="Shortcuts and Formulas" size="m" onClose={onClose}>
      <dl className="sh-keys">{list.map(([a, k]) => <div key={a}><dt>{a}</dt><dd><kbd>{key(k)}</kbd></dd></div>)}</dl>
      <p className="sh-tip">To move a row or column, click its number or letter, then drag it. To fill cells, drag the small square at the corner of what you picked.</p>
      <h3 className="sh-h">Formulas</h3>
      <p className="sh-tip">Start with =, like =B2*C2. Put words in quotes.</p>
      <ul className="sh-fns">{Object.values(HINTS).map((h) => <li key={h}><code>={h}</code></li>)}</ul>
    </Dialog>
  );
}
