"use client";

import { useState } from "react";
import { alignOf, colName, parseNum, show, type Chart, type Sh } from "@/lib/notebook/sheet";

// The sheet's charts (Dec 29), drawn from the cells they read, so they change along with them. Each says its exact numbers
// under the mouse; the cells themselves are the table behind it.

const MAX_SERIES = 8;
type Data = { cats: string[]; list: { name: string; at: number; ys: (number | null)[] }[]; xs?: (number | null)[]; left: number };
// The first column is the names (or the numbers along the bottom, for dots) and the first row the headings, when they read that way.
export function readChart(q: Chart, s: Sh, v: string[][], off: Set<number>): Data {
  const [r1, c1, r2, c2] = q.b, rows = Array.from({ length: Math.min(r2, v.length - 1) - r1 + 1 }, (_, i) => r1 + i).filter((r) => !off.has(r));
  const num = (r: number, c: number) => { const t = v[r]?.[c] ?? ""; return t ? parseNum(t) : null; };
  const cols = Array.from({ length: c2 - c1 + 1 }, (_, i) => c1 + i);
  const head = rows.length > 1 && cols.some((c) => v[rows[0]!]?.[c]) && cols.slice(cols.length > 1 ? 1 : 0).every((c) => num(rows[0]!, c) === null) && cols.some((c) => num(rows[1]!, c) !== null || num(rows[rows.length - 1]!, c) !== null);
  const body = head ? rows.slice(1) : rows;
  const names = cols.length > 1 && (q.k === "dots" || body.some((r) => (v[r]?.[c1] ?? "") && num(r, c1) === null) || (head && !(v[rows[0]!]?.[c1] ?? "")) || alignOf(v[body[0] ?? 0]?.[c1] ?? "", s.c[`${body[0]}:${c1}`]) === "l" || body.every((r) => /^(19|20)\d\d$/.test(v[r]?.[c1] ?? "")));
  let last = body.length;
  while (last > 0 && cols.every((c) => !(v[body[last - 1]!]?.[c] ?? ""))) last--;
  const use = body.slice(0, last), data = (names ? cols.slice(1) : cols).filter((c) => use.some((r) => num(r, c) !== null));
  const most = q.k === "pie" ? 1 : q.k === "dots" ? 3 : MAX_SERIES;
  return {
    cats: use.map((r) => (names ? show(v[r]?.[c1] ?? "", s.c[`${r}:${c1}`]) : String(r - (head ? r1 : r1 - 1)))),
    list: data.slice(0, most).map((c, i) => ({ name: (head && v[rows[0]!]?.[c]) || `Column ${colName(c)}`, at: i, ys: use.map((r) => num(r, c)) })),
    xs: q.k === "dots" ? use.map((r, i) => (names ? num(r, c1) : i + 1)) : undefined,
    left: Math.max(0, data.length - most),
  };
}
const say = (n: number) => Number(n.toPrecision(10)).toLocaleString("en-US", { maximumFractionDigits: 4 });
const short = (n: number) => { const a = Math.abs(n); return a >= 1e9 ? `${say(+(n / 1e9).toFixed(1))}B` : a >= 1e6 ? `${say(+(n / 1e6).toFixed(1))}M` : a >= 1e4 ? `${say(+(n / 1e3).toFixed(1))}K` : say(n); };
function ticks(lo: number, hi: number, n: number): number[] {
  if (lo === hi) { hi = lo + 1; if (lo > 0) lo = 0; }
  const raw = (hi - lo) / Math.max(1, n), p = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map((x) => x * p).find((x) => x >= raw - 1e-12)!;
  const out: number[] = [];
  for (let x = Math.floor(lo / step + 1e-9) * step; out.length < 60; x += step) { out.push(Number(x.toPrecision(12))); if (x >= hi - step * 1e-9) break; }
  return out;
}
const cut = (t: string, px: number) => { const n = Math.max(2, Math.floor(px / 6.2)); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
// A bar with its far end rounded.
const bar = (x: number, y: number, w: number, h: number, end: "t" | "b" | "l" | "r" | "") => {
  const r = Math.min(4, w / 2, h / 2), [a, b, c, d] = [end === "t" || end === "l" ? r : 0, end === "t" || end === "r" ? r : 0, end === "b" || end === "r" ? r : 0, end === "b" || end === "l" ? r : 0];
  return `M${x + a} ${y}H${x + w - b}Q${x + w} ${y} ${x + w} ${y + b}V${y + h - c}Q${x + w} ${y + h} ${x + w - c} ${y + h}H${x + d}Q${x} ${y + h} ${x} ${y + h - d}V${y + a}Q${x} ${y} ${x + a} ${y}Z`;
};

export default function ChartView({ q, s, v, off }: { q: Chart; s: Sh; v: string[][]; off: Set<number> }) {
  const [at, setAt] = useState<{ i: number; k?: number; x: number; y: number } | null>(null);
  const d = readChart(q, s, v, off), W = q.w - 24, legend = d.list.length > 1 || q.k === "pie";
  const H = Math.max(60, q.h - 22 - (q.t ? 26 : 0) - (legend ? 24 : 0) - (d.left ? 18 : 0));
  const ink = (i: number) => `var(--sc${(i % MAX_SERIES) + 1})`;
  const nothing = !d.list.length || !d.cats.length;
  const tip = (title: string, rows: { name: string; at: number; v: string }[]) => at && (
    <div className="sh-ctip" style={{ left: Math.min(at.x + 12, W - 130), top: Math.max(0, at.y - 12) }}>
      <b>{title}</b>{rows.map((r) => <span key={r.name}><i style={{ background: ink(r.at) }} />{r.name} <em>{r.v}</em></span>)}
    </div>
  );
  const where = (e: React.PointerEvent) => { const b = e.currentTarget.closest("svg")!.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top }; };
  const alt = nothing ? "Nothing to chart yet" : `${q.t || "Chart"}: ${d.list.map((l) => l.name).join(", ")} for ${d.cats.length} ${d.cats.length === 1 ? "item" : "items"}`;

  let art: React.ReactNode = null, hover: React.ReactNode = null;
  if (nothing) art = null;
  else if (q.k === "pie") {
    const ys = d.list[0]!.ys.map((y) => Math.max(0, y ?? 0)), total = ys.reduce((a, y) => a + y, 0);
    // More slices than colors: the small ones go together.
    const order = ys.map((y, i) => ({ y, i, name: d.cats[i]! })).filter((x) => x.y > 0), big = order.length > MAX_SERIES ? [...order].sort((a, b) => b.y - a.y).slice(0, MAX_SERIES - 1).sort((a, b) => a.i - b.i) : order;
    const parts = [...big, ...(big.length < order.length ? [{ y: total - big.reduce((a, x) => a + x.y, 0), i: -1, name: "Other" }] : [])];
    const R = Math.min(H, W * 0.55) / 2 - 4, cx = R + 8, cy = H / 2;
    let turn = -Math.PI / 2;
    art = <>
      {parts.map((p, k) => {
        const from = turn, by = total ? (p.y / total) * Math.PI * 2 : 0; turn += by;
        const pt = (a: number, r = R) => `${cx + Math.cos(a) * r} ${cy + Math.sin(a) * r}`, mid = from + by / 2;
        return <g key={p.i} onPointerMove={(e) => setAt({ i: k, ...where(e) })}>
          <path d={by > Math.PI * 2 - 1e-6 ? `M${cx - R} ${cy}a${R} ${R} 0 1 1 0 .01Z` : `M${cx} ${cy}L${pt(from)}A${R} ${R} 0 ${by > Math.PI ? 1 : 0} 1 ${pt(turn)}Z`} fill={ink(k)} stroke="var(--surface)" strokeWidth="2" opacity={at && at.i !== k ? 0.55 : 1} />
          {by > 0.35 && R > 50 && <text x={cx + Math.cos(mid) * R * 0.66} y={cy + Math.sin(mid) * R * 0.66 + 4} textAnchor="middle" className="on">{Math.round((p.y / total) * 100)}%</text>}
        </g>;
      })}
      {parts.map((p, k) => k * 19 + 16 < H && <g key={`l${p.i}`} transform={`translate(${cx + R + 18} ${Math.max(8, H / 2 - parts.length * 9.5) + k * 19})`}><rect width="10" height="10" rx="3" fill={ink(k)} /><text x="16" y="9">{cut(p.name, W - cx - R - 40)}</text></g>)}
    </>;
    if (at && parts[at.i]) hover = tip(parts[at.i]!.name, [{ name: d.list[0]!.name, at: at.i, v: `${say(parts[at.i]!.y)} (${((parts[at.i]!.y / total) * 100).toFixed(1)}%)` }]);
  } else {
    const flat = q.k === "bar", stack = !!q.st && (q.k === "col" || q.k === "bar" || q.k === "area"), n = d.cats.length;
    const sums = d.cats.map((_, i) => d.list.reduce((a, l) => { const y = l.ys[i] ?? 0; return y >= 0 ? [a[0]! + y, a[1]!] : [a[0]!, a[1]! + y]; }, [0, 0]));
    const all = stack ? sums.flat() : d.list.flatMap((l) => l.ys.filter((y): y is number => y !== null));
    let lo = Math.min(...all), hi = Math.max(...all);
    if (q.k !== "line" && q.k !== "dots") { lo = Math.min(0, lo); hi = Math.max(0, hi); } else if (lo > 0 && lo < hi * 0.5) lo = 0;
    const T = ticks(lo, hi, Math.max(2, Math.floor((flat ? W : H) / (flat ? 90 : 46))));
    lo = T[0]!; hi = T[T.length - 1]!;
    const padL = flat ? Math.min(W * 0.32, Math.max(...d.cats.map((c) => c.length)) * 6.2 + 12) : Math.max(...T.map((t) => short(t).length)) * 6.6 + 12, padB = 24, top = 8;
    const PW = W - padL - 12, PH = H - padB - top;
    const val = (y: number) => (flat ? padL + ((y - lo) / (hi - lo)) * PW : top + PH - ((y - lo) / (hi - lo)) * PH), zero = val(Math.max(lo, Math.min(hi, 0)));
    const step = (flat ? PH : PW) / n, mid = (i: number) => (flat ? top : padL) + step * (i + 0.5);
    const xs = d.xs?.filter((x): x is number => x !== null) ?? [], TX = q.k === "dots" ? ticks(Math.min(...xs), Math.max(...xs), Math.max(2, Math.floor(PW / 70))) : [];
    const px = (x: number) => padL + ((x - TX[0]!) / (TX[TX.length - 1]! - TX[0]!)) * PW;
    const every = Math.max(1, Math.ceil((flat ? 15 : Math.min(96, Math.max(...d.cats.map((c) => c.length)) * 6.2 + 10)) / step));
    const near = (e: React.PointerEvent) => { const p = where(e); setAt({ i: Math.max(0, Math.min(n - 1, Math.floor(((flat ? p.y - top : p.x - padL)) / step))), ...p }); };
    art = <>
      {T.map((t) => flat ? <g key={t}><line x1={val(t)} x2={val(t)} y1={top} y2={top + PH} className={t === 0 ? "base" : "gr"} /><text x={val(t)} y={H - 8} textAnchor="middle">{short(t)}</text></g>
        : <g key={t}><line x1={padL} x2={padL + PW} y1={val(t)} y2={val(t)} className={t === 0 ? "base" : "gr"} /><text x={padL - 7} y={val(t) + 4} textAnchor="end">{short(t)}</text></g>)}
      {q.k === "dots" ? TX.map((t) => <text key={t} x={px(t)} y={H - 8} textAnchor="middle">{short(t)}</text>)
        : d.cats.map((c, i) => i % every === 0 && (flat ? <text key={i} x={padL - 7} y={mid(i) + 4} textAnchor="end">{cut(c, padL - 12)}</text> : <text key={i} x={mid(i)} y={H - 8} textAnchor="middle">{cut(c, step * every - 6)}</text>))}
      {at && q.k !== "dots" && (flat || q.k === "col" ? <rect className="hl" x={flat ? padL : mid(at.i) - step / 2} y={flat ? mid(at.i) - step / 2 : top} width={flat ? PW : step} height={flat ? step : PH} /> : <line className="cross" x1={mid(at.i)} x2={mid(at.i)} y1={top} y2={top + PH} />)}
      {(q.k === "col" || q.k === "bar") && d.cats.map((_, i) => {
        const m = stack ? 1 : d.list.length, room = Math.min(step * 0.76, 24 * m + 2 * (m - 1)), one = Math.max(1, (room - 2 * (m - 1)) / m), up = [0, 0];
        return d.list.map((l, k) => {
          const y = l.ys[i];
          if (!y) return null;
          const side = y >= 0 ? 0 : 1, from = stack ? up[side]! : 0, last = !stack || !d.list.slice(k + 1).some((o) => (o.ys[i] ?? 0) * y > 0);
          if (stack) up[side] = from + y;
          const a = stack ? val(from) : zero, z = val(from + y), pos = mid(i) - room / 2 + (stack ? 0 : k * (one + 2)), gap = stack && from ? 2 : 0;
          const len = Math.max(1, Math.abs(z - a) - gap);
          return flat ? <path key={l.at} d={bar(y >= 0 ? a + gap : z, pos, len, one, last ? (y >= 0 ? "r" : "l") : "")} fill={ink(l.at)} /> : <path key={l.at} d={bar(pos, y >= 0 ? z : a + gap, one, len, last ? (y >= 0 ? "t" : "b") : "")} fill={ink(l.at)} />;
        });
      })}
      {(q.k === "line" || q.k === "area") && (() => {
        const under = d.cats.map(() => 0);
        return d.list.map((l) => {
          const pts = l.ys.map((y, i) => (y === null && !stack ? null : { x: mid(i), y: val((stack ? under[i]! : 0) + (y ?? 0)), b: val(stack ? under[i]! : Math.max(lo, Math.min(hi, 0))) }));
          if (stack) l.ys.forEach((y, i) => (under[i]! += y ?? 0));
          const runs: { x: number; y: number; b: number }[][] = [];
          pts.forEach((p, i) => { if (!p) return; if (i && pts[i - 1]) runs[runs.length - 1]!.push(p); else runs.push([p]); });
          return <g key={l.at}>
            {q.k === "area" && runs.map((r, i) => <path key={i} d={`M${r.map((p) => `${p.x} ${p.y}`).join("L")}L${[...r].reverse().map((p) => `${p.x} ${p.b}`).join("L")}Z`} fill={ink(l.at)} opacity={stack ? 0.55 : 0.16} />)}
            {runs.map((r, i) => <path key={i} d={`M${r.map((p) => `${p.x} ${p.y}`).join("L")}`} fill="none" stroke={ink(l.at)} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />)}
            {pts.map((p, i) => p && (n <= 24 || at?.i === i) && <circle key={i} cx={p.x} cy={p.y} r={at?.i === i ? 5 : 4} fill={ink(l.at)} stroke="var(--surface)" strokeWidth="2" />)}
          </g>;
        });
      })()}
      {q.k === "dots" && d.list.map((l) => l.ys.map((y, i) => { const x = d.xs![i]; return y === null || x === null || x === undefined ? null : <circle key={`${l.at}:${i}`} cx={px(x)} cy={val(y)} r={at?.i === i && at.k === l.at ? 6 : 4.5} fill={ink(l.at)} stroke="var(--surface)" strokeWidth="2" onPointerMove={(e) => setAt({ i, k: l.at, ...where(e) })} />; }))}
      {q.k !== "dots" && <rect x={flat ? 0 : padL} y={top} width={flat ? W : PW} height={PH} fill="transparent" onPointerMove={near} />}
    </>;
    if (at && q.k === "dots") { const l = d.list.find((o) => o.at === at.k); if (l) hover = tip(l.name, [{ name: `${say(d.xs![at.i]!)}:`, at: l.at, v: say(l.ys[at.i]!) }]); }
    else if (at && at.i < n) hover = tip(d.cats[at.i]!, d.list.filter((l) => l.ys[at.i] !== null).map((l) => ({ name: l.name, at: l.at, v: say(l.ys[at.i]!) })));
  }
  return (
    <figure className="sh-fig" onPointerLeave={() => setAt(null)}>
      {q.t && <figcaption>{q.t}</figcaption>}
      {legend && q.k !== "pie" && !nothing && <div className="sh-leg">{d.list.map((l) => <span key={l.at}><i style={{ background: ink(l.at) }} />{l.name}</span>)}</div>}
      {nothing ? <p className="sh-tip">There are no numbers in these cells yet.</p> : <div style={{ position: "relative" }}><svg width={W} height={H} role="img" aria-label={alt}>{art}</svg>{hover}</div>}
      {d.left > 0 && <p className="sh-left">{d.left} more {d.left === 1 ? "column isn’t" : "columns aren’t"} shown. Pick fewer for each chart.</p>}
    </figure>
  );
}
