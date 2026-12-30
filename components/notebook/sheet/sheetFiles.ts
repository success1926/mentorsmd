import { FONTS, fromTsv, isFormula, linkOf, parseNum, type CellFmt, type Extras, type Sh, type SheetLimits } from "@/lib/notebook/sheet";
import type { Cell, CellValue } from "exceljs";

// Bringing an Excel or CSV file in (Dec 29). It's read here in the browser; nothing is sent until the sheet saves.

// Commas or semicolons between, quotes around what has them inside.
function fromCsv(text: string): string[][] {
  const t = text.replace(/^\ufeff/, "").replace(/\r\n?/g, "\n"), first = t.slice(0, t.indexOf("\n") + 1 || undefined), sep = first.split("\t").length > 1 ? "\t" : first.split(";").length > first.split(",").length ? ";" : ",";
  if (sep === "\t") return fromTsv(t);
  const out: string[][] = [[]];
  let cell = "", quoted = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i]!;
    if (quoted) { if (c === '"' && t[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c; }
    else if (c === '"' && !cell) quoted = true;
    else if (c === sep) { out[out.length - 1]!.push(cell); cell = ""; }
    else if (c === "\n") { out[out.length - 1]!.push(cell); out.push([]); cell = ""; }
    else cell += c;
  }
  if (cell || out[out.length - 1]!.length) out[out.length - 1]!.push(cell); else out.pop();
  return out.length ? out : [[""]];
}
const two = (n: number) => String(n).padStart(2, "0");
function wordsOf(v: CellValue): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  if (v instanceof Date) {
    const day = `${v.getUTCMonth() + 1}/${v.getUTCDate()}/${v.getUTCFullYear()}`, h = v.getUTCHours(), m = v.getUTCMinutes(), clock = `${h % 12 || 12}:${two(m)} ${h < 12 ? "AM" : "PM"}`;
    return v.getUTCFullYear() < 1901 ? clock : h || m ? `${day} ${clock}` : day;
  }
  if (typeof v === "object") {
    if ("richText" in v) return v.richText.map((x) => x.text).join("");
    if ("error" in v) return String(v.error);
    if ("hyperlink" in v) return typeof v.text === "string" ? v.text : wordsOf(v.text as CellValue);
    if ("result" in v) return wordsOf(v.result as CellValue);
    return "";
  }
  return String(v);
}
const hexOf = (c?: { argb?: string }) => (c?.argb && /^[0-9a-f]{8}$/i.test(c.argb) ? `#${c.argb.slice(2).toLowerCase()}` : undefined);
function looksOf(x: Cell): CellFmt {
  const f: CellFmt = {}, { font, fill, alignment: al, border, numFmt } = x;
  if (font?.bold) f.b = 1;
  if (font?.italic) f.i = 1;
  if (font?.underline && !x.hyperlink) f.u = 1;
  if (font?.strike) f.s = 1;
  const ink = hexOf(font?.color), bg = fill?.type === "pattern" && fill.pattern !== "none" ? hexOf(fill.fgColor) : undefined;
  if (ink && ink !== "#000000" && !x.hyperlink) f.tc = ink;
  if (bg && bg !== "#ffffff") f.bg = bg;
  if (font?.size && ![10, 11, 12].includes(font.size)) f.fs = Math.max(6, Math.min(72, Math.round(font.size)));
  const ff = Object.entries(FONTS).find(([k, [n]]) => k !== "arial" && n === font?.name);
  if (ff) f.ff = ff[0];
  if (al?.horizontal === "left" || al?.horizontal === "center" || al?.horizontal === "right") f.al = al.horizontal[0] as "l";
  if (al?.vertical === "top" || al?.vertical === "middle") f.va = al.vertical[0] as "t";
  if (al?.wrapText) f.w = 1;
  const sides = ([["t", border?.top], ["r", border?.right], ["b", border?.bottom], ["l", border?.left]] as const).filter(([, b]) => b?.style);
  if (sides.length) { f.bd = sides.map(([k]) => k).join(""); const b = sides[0]![1]!, s = b.style!; const bs = /medium|thick/.test(s) ? 2 : /dash/i.test(s) ? 3 : s === "dotted" ? 4 : s === "double" ? 5 : 1; if (bs > 1) f.bs = bs; const c = hexOf(b.color as { argb?: string }); if (c && c !== "#000000") f.bc = c; }
  if (numFmt && numFmt !== "General") {
    const dec = /\.(0+)/.exec(numFmt)?.[1]?.length ?? 0;
    if (numFmt === "@") f.nf = "x";
    else if (/^0(\.0+)?%$/.test(numFmt)) { f.nf = "p"; if (dec) f.d = dec; }
    else if (/^#,##0(\.0+)?$/.test(numFmt)) { f.nf = "n"; f.d = dec; }
    else if (/^"?\$"?#,##0(\.0+)?$/.test(numFmt)) { f.nf = "u"; f.d = dec; }
    else if (/^m{1,2}[/-]d{1,2}[/-]y{2,4}(;@)?$/i.test(numFmt)) void 0; // how dates read here anyway
    else { f.nf = "k"; f.np = numFmt.replace(/;@$/, "").replace(/\[\$([^\]-]*)[^\]]*\]/g, '"$1"').replace(/\\(.)/g, "$1").slice(0, 80); }
  }
  const nt = x.note;
  if (nt) f.nt = (typeof nt === "string" ? nt : (nt.texts ?? []).map((q) => q.text).join("")).slice(0, 2000);
  const ln = x.hyperlink ? linkOf(x.hyperlink) : null;
  if (ln) f.ln = ln;
  return f;
}
export async function readFile(file: File, max: SheetLimits): Promise<{ tabs: Sh[]; cut: boolean }> {
  if (file.size > 10_000_000) throw new Error("too big");
  let cut = false;
  const box = (m: string[][]): string[][] => {
    const wide = Math.max(1, ...m.map((r) => r.length));
    if (m.length > max.rows + 1 || wide > max.cols || m.some((r) => r.some((t) => t.length > max.cell))) cut = true;
    const w = Math.min(wide, max.cols);
    return m.slice(0, max.rows + 1).map((r) => Array.from({ length: w }, (_, i) => (r[i] ?? "").slice(0, max.cell)));
  };
  const plain = file.name.replace(/\.[^.]+$/, "").replace(/[[\]*?/\\:!]/g, " ").trim().slice(0, 50) || "Imported";
  if (!/\.xlsx$/i.test(file.name)) return { tabs: [{ m: box(fromCsv(await file.text())), c: {}, w: {}, h: {}, o: [], x: { z: [0, 0] }, name: plain }], cut };
  const mod = await import("exceljs"), Excel = (mod as unknown as { default?: typeof mod }).default ?? mod, wb = new Excel.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  const tabs = wb.worksheets.filter((ws) => ws.state !== "veryHidden").slice(0, 20).map((ws): Sh => {
    const m: string[][] = [], c: Record<string, CellFmt> = {}, w: Record<string, number> = {}, h: Record<string, number> = {}, hr: number[] = [], hc: number[] = [], z = ws.views[0];
    ws.eachRow({ includeEmpty: false }, (row, n) => {
      if (n > max.rows + 1) { cut = true; return; }
      const out = (m[n - 1] ??= []);
      if (row.hidden) hr.push(n - 1); else if (row.height && Math.abs(row.height - 15) > 2) h[n - 1] = Math.round(Math.max(18, Math.min(600, row.height * (4 / 3))));
      row.eachCell({ includeEmpty: true }, (x, i) => {
        if (i > max.cols) { cut = true; return; }
        const f = x.isMerged && x.master !== x ? {} : looksOf(x), v = x.value;
        const formula = v && typeof v === "object" && ("formula" in v || "sharedFormula" in v) ? x.formula : undefined, t = x.isMerged && x.master !== x ? "" : formula ? `=${formula.replace(/_xl(fn|ws)\.(_xl(fn|ws)\.)?/g, "")}` : wordsOf(v);
        out[i - 1] = !formula && isFormula(t) ? `'${t}` : t;
        if (f.nf === "p" && t && !isFormula(t) && parseNum(t) !== null) out[i - 1] = String(parseNum(t));
        if (Object.keys(f).length) c[`${n - 1}:${i - 1}`] = f;
      });
    });
    for (let r = 0; r < m.length; r++) m[r] ??= [];
    const grid = box(m.length ? m : [[""]]), C = grid[0]!.length, x: Extras = { z: z?.state === "frozen" ? [Math.min(50, z.ySplit ?? 0), Math.min(20, z.xSplit ?? 0)] : [0, 0] };
    (ws.columns ?? []).forEach((q, i) => { if (i >= C) return; if (q?.hidden) hc.push(i); else if (q?.width) w[i] = Math.round(Math.max(24, Math.min(1000, q.width * 7 + 5))); });
    if (hr.length && hr.length < grid.length) x.hr = hr;
    if (hc.length && hc.length < C) x.hc = hc;
    if (z?.showGridLines === false) x.gl = 0;
    const merges = (ws.model as unknown as { merges?: string[] }).merges ?? [], at = (t: string) => { const q = /^([A-Z]+)(\d+)$/.exec(t); return q ? ([+q[2]! - 1, [...q[1]!].reduce((a, k) => a * 26 + k.charCodeAt(0) - 64, 0) - 1] as const) : null; };
    const g = merges.flatMap((t): [number, number, number, number][] => { const [p, q] = t.split(":").map(at); return p && q && q[0] < grid.length && q[1] < C ? [[p[0], p[1], q[0], q[1]]] : []; });
    if (g.length) x.g = g.slice(0, 500);
    const tab = hexOf(ws.properties?.tabColor as { argb?: string });
    if (tab) x.tab = tab;
    return { m: grid, c, w, h, o: [], x, name: ws.name.slice(0, 60) };
  });
  if (!tabs.length) throw new Error("empty");
  return { tabs, cut };
}
