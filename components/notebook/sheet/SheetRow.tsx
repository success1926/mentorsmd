"use client";

import { memo } from "react";
import { alignOf, boldTop, checkOk, colName, fillOf, FONTS, inkOf, isDark, linkOf, parseNum, show, type CellFmt, type Extras, type Sh } from "@/lib/notebook/sheet";
import { Chevron } from "../icons";

// One row of the sheet (Dec 29), drawn only while it's in sight.

export const PT = 4 / 3; // points to pixels
export const SIZE = 10; // a cell's size in points, unless it was changed
let face = "sans-serif", pen: CanvasRenderingContext2D | null = null;
export const setFace = (f: string) => { face = f; };
export function textWidth(t: string, f: CellFmt | undefined): number {
  pen ??= typeof document === "undefined" ? null : document.createElement("canvas").getContext("2d");
  if (!pen) return t.length * 7;
  pen.font = `${f?.i ? "italic " : ""}${f?.b ? 700 : 400} ${(f?.fs ?? SIZE) * PT}px ${f?.ff ? FONTS[f.ff]![1] : face}`;
  return Math.max(...t.split("\n").map((x) => pen!.measureText(x.length > 1000 ? x.slice(0, 1000) : x).width));
}

const LINE = ["", "1px solid", "2px solid", "1px dashed", "1px dotted", "3px double"];
export const borderOf = (f: CellFmt) => `${LINE[f.bs ?? 1]} ${f.bc ?? "currentColor"}`;
// light: for the copied table, which lands on white paper.
export function cellStyle(f: CellFmt | undefined, t: string, light = false): Record<string, string> {
  const o: Record<string, string> = {};
  if (f?.b) o.fontWeight = "700";
  if (f?.i) o.fontStyle = "italic";
  if (f?.u || f?.s) o.textDecoration = [f.u && "underline", f.s && "line-through"].filter(Boolean).join(" ");
  const bg = fillOf(f), ink = inkOf(f);
  if (bg) { o.background = bg; if (!light) o.color = isDark(bg) ? "#ffffff" : "#1d2a23"; }
  if (ink) o.color = light || bg ? ink : `color-mix(in srgb, ${ink} 70%, var(--ink))`;
  if (f?.fs) o.fontSize = light ? `${f.fs}pt` : `${f.fs * PT}px`;
  if (f?.ff) o.fontFamily = FONTS[f.ff]![1];
  const al = alignOf(t, f);
  if (al !== "l") o.textAlign = al === "r" ? "right" : "center";
  if (f?.va) o.verticalAlign = f.va === "t" ? "top" : f.va === "m" ? "middle" : "bottom";
  if (light && f?.bd) for (const [k, side] of [["t", "Top"], ["r", "Right"], ["b", "Bottom"], ["l", "Left"]] as const) if (f.bd.includes(k)) o[`border${side}`] = `${LINE[f.bs ?? 1]} ${f.bc ?? "#000000"}`;
  return o;
}
// Where a cell's link goes: its own, the one in =HYPERLINK("…"), or the web address typed in it.
export function linkIn(raw: string, value: string, f?: CellFmt): string | null {
  if (f?.ln) return f.ln;
  const h = /^=HYPERLINK\(\s*"([^"]+)"/i.exec(raw);
  return h ? linkOf(h[1]!) : /^(https?:\/\/|www\.)\S+$/i.test(value) || /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(value) ? linkOf(value) : null;
}
// A number that's too wide loses decimals first; one that still doesn't fit shows as ###.
function fitted(t: string, f: CellFmt | undefined, room: number): string {
  if (textWidth(t, f) <= room) return t;
  const n = f?.nf ? null : parseNum(t);
  if (n !== null && /^-?\d*\.\d+$/.test(t)) for (let d = t.length - t.indexOf(".") - 2; d >= 0; d--) { const x = n.toFixed(d); if (textWidth(x, f) <= room) return x; }
  return "#".repeat(Math.max(1, Math.floor(room / textWidth("#", f))));
}

// Merged cells: which one shows, and how far it reaches among the lines in sight.
export type Cover = { r: number; c: number; vr: number; vc: number; rs: number; cs: number; w: number };
type Props = {
  r: number; s: Sh; cells?: string[]; raw?: string[]; fmts: Record<string, CellFmt>; looks: Record<string, CellFmt>; vals: string[][]; cover: Map<string, Cover> | null;
  cols: number[]; widths: number[]; lefts: number[]; fc: number; h: number; fixed: boolean; top: number | null; edge: boolean;
  sel: string; at: number; hit: string; filter: string; grab: boolean; edit: boolean; ready: boolean; formulas: boolean; under: number; lists?: string[][]; x?: Extras;
};
export default memo(function Row(p: Props) {
  const { r, cells, raw, fmts, looks, cols, widths, fc, h, x } = p;
  const old = boldTop(x) && r === 0, legacy = boldTop(x);
  const sel = p.sel ? p.sel.split(",").map((t) => t.split("-").map(Number) as [number, number]) : [];
  const text = (c: number) => (p.formulas && raw?.[c]?.startsWith("=") ? raw[c]! : cells?.[c] ?? "");
  // Words that don't fit run on over the empty cells beside them.
  const over = new Map<number, { w: number; m: number }>(), noLine = new Set<number>();
  if (p.ready) cols.forEach((c, i) => {
    const t = text(c);
    if (!t || p.cover?.has(`${r}:${c}`)) return;
    const f = { ...fmts[`${r}:${c}`], ...looks[`${r}:${c}`] };
    if (f.w || f.cl || f.cb || f.dd !== undefined || (!p.formulas && parseNum(t) !== null && f.nf !== "x")) return;
    const need = textWidth(old ? show(t, f) : show(t, f), old ? { ...f, b: 1 } : f) + 14, w = widths[c]!;
    if (need <= w) return;
    const al = alignOf(t, f), side = i < cols.filter((q) => q < fc).length;
    const reach = (dir: 1 | -1, want: number) => { let got = 0; for (let j = i + dir; got < want && j >= 0 && j < cols.length; j += dir) { const q = cols[j]!; if (text(q) || p.cover?.has(`${r}:${q}`) || (q < fc) !== side || fmts[`${r}:${q}`]?.dd !== undefined || fmts[`${r}:${q}`]?.cb) break; got += widths[q]!; noLine.add(dir > 0 ? cols[j - 1]! : q); } return got; };
    const right = al === "l" ? reach(1, need - w) : al === "c" ? reach(1, (need - w) / 2) : 0, left = al === "r" ? reach(-1, need - w) : al === "c" ? reach(-1, (need - w) / 2) : 0;
    if (right || left) over.set(c, { w: w + left + right, m: -left });
  });
  return (
    <tr className={[old && "sh-head", p.top !== null && "fz", p.edge && "edge"].filter(Boolean).join(" ") || undefined} data-tr={r} style={{ height: h }}>
      <th scope="row" data-row={r} className={sel.length ? (p.grab ? "in grab" : "in") : undefined} style={p.top !== null ? { top: p.top } : undefined} title={sel.length && p.grab ? "Drag to Move" : undefined}>
        {r + 1}
        {p.under > 0 && <button type="button" className="sh-un" data-un={`r:${r + 1}:${p.under}`} aria-label="Show Hidden Rows" title="Show Hidden Rows" />}
        {p.edit && <span className="sh-rr" data-rr={r} />}
      </th>
      {cols.map((c) => {
        const k = `${r}:${c}`, g = p.cover?.get(k);
        if (g && (g.vr !== r || g.vc !== c)) return null;
        const id = g ? `${g.r}:${g.c}` : k, gc = g ? g.c : c;
        const f0 = fmts[id], look = looks[id], f: CellFmt | undefined = look || old ? { ...(old ? { b: 1 as const } : {}), ...f0, ...look } : f0;
        const t = g ? (p.formulas && p.s.m[g.r]?.[g.c]?.startsWith("=") ? p.s.m[g.r]![g.c]! : p.vals[g.r]?.[g.c] ?? "") : text(c);
        const on = sel.some(([a, z]) => c >= a && c <= z), cur = p.at === gc && (g ? true : p.at === c), ov = over.get(c), froz = c < fc;
        const bad = f?.vr !== undefined && x?.vr?.[f.vr] && !checkOk(x.vr[f.vr]!, t), link = t && !f?.cb ? linkIn(p.s.m[g ? g.r : r]?.[gc] ?? "", t, f) : null;
        const list = f?.dd === undefined ? undefined : p.lists?.[f.dd] ?? [], pill = list && t ? x?.oc?.[f!.dd!]?.[list.indexOf(t)] : undefined;
        const w = g ? g.w : widths[c]!, seen = p.formulas && t.startsWith("=") ? t : show(t, f), plainNumber = parseNum(t) !== null && f?.nf !== "x";
        const body = p.ready && plainNumber && !f?.w && !f?.cb && f?.dd === undefined ? fitted(seen, f, w - 11) : seen;
        const cls = [f?.w && "wr", on && "sel", cur && "cur", p.hit && p.hit.includes(`,${c},`) && "hit", list && "dd", ov && "ov", noLine.has(c) && "nl", froz && "fz", froz && !cols.some((q) => q > c && q < fc) && "edge", legacy && "old"].filter(Boolean).join(" ");
        const style: Record<string, string | number> = f || t ? cellStyle(f, t) : {};
        if (froz) style.left = p.lefts[c]!;
        if (p.top !== null) style.top = p.top;
        if (link) { if (!f?.tc) style.color = "var(--accent)"; style.textDecoration = "underline"; }
        const tall = g ? undefined : p.fixed ? Math.max(12, h - 6) : undefined;
        return (
          <td key={c} data-k={id} role="gridcell" aria-selected={on} className={cls || undefined} style={style} rowSpan={g && g.rs > 1 ? g.rs : undefined} colSpan={g && g.cs > 1 ? g.cs : undefined} title={f?.nt ?? (body !== seen ? seen : undefined)}>
            {f?.cb && (t === "TRUE" || t === "FALSE" || !t) ? <span className={`sh-chk${t === "TRUE" ? " on" : ""}`} data-chk="" role="checkbox" aria-checked={t === "TRUE"} aria-label={t === "TRUE" ? "Ticked" : "Not ticked"}>{t === "TRUE" && <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 6.4 4.8 9 10 3.2" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>}</span>
              : list ? <span className="sh-pick">{t ? <span className="sh-pill" style={pill ? { background: pill, color: isDark(pill) ? "#fff" : "#1d2a23" } : undefined}>{seen}</span> : <span />}<span className="sh-dd" data-dd=""><Chevron dir="down" size={12} /></span></span>
              : seen ? <div className="sh-in" style={ov ? { width: ov.w - 13, marginLeft: ov.m } : tall ? { maxHeight: tall } : undefined}>{body}</div> : null}
            {f?.bd && <i className="sh-bd" aria-hidden="true" style={{ borderTop: f.bd.includes("t") ? borderOf(f) : undefined, borderRight: f.bd.includes("r") ? borderOf(f) : undefined, borderBottom: f.bd.includes("b") ? borderOf(f) : undefined, borderLeft: f.bd.includes("l") ? borderOf(f) : undefined, color: "var(--ink)" }} />}
            {f?.nt && <i className="sh-nt" aria-hidden="true" />}
            {bad && <i className="sh-bad" title={x!.vr![f!.vr!]!.tip || "This isn’t what the cell’s rule asks for."} />}
            {p.filter[c] && p.filter[c] !== " " && <button type="button" data-keep="" data-fb={c} className={`sh-fb${p.filter[c] === "1" ? " on" : ""}`} aria-label={`Filter ${t || colName(c)}`}><Chevron dir="down" size={13} /></button>}
          </td>
        );
      })}
    </tr>
  );
});
