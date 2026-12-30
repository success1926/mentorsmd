import { cellName, FONTS, formulaKnown, fromTsv, linkOf, type Area, type CellFmt } from "@/lib/notebook/sheet";

// What was copied somewhere else (Dec 29): Google Sheets, Excel and web pages put a table on the clipboard, looks and all.
export type Cell = { t: string; f?: CellFmt | null; v?: string; formula?: string; r: number; c: number };
export type Pasted = { rows: Cell[][]; g: Area[] };

const hexOf = (v: string): string | undefined => {
  const t = v.trim().toLowerCase(), m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(t);
  if (m) return `#${m[1]!.length === 3 ? [...m[1]!].map((x) => x + x).join("") : m[1]}`;
  const q = /^rgba?\((\d+)[ ,]+(\d+)[ ,]+(\d+)(?:[ ,/]+([\d.]+))?\)$/.exec(t);
  if (q) return q[4] === "0" ? undefined : `#${[q[1], q[2], q[3]].map((x) => Math.min(255, +x!).toString(16).padStart(2, "0")).join("")}`;
  return ({ black: "#000000", white: "#ffffff", red: "#ff0000", blue: "#0000ff", green: "#008000", yellow: "#ffff00", windowtext: "#000000" } as Record<string, string>)[t];
};
const SIDES = [["t", "top"], ["r", "right"], ["b", "bottom"], ["l", "left"]] as const;
function looksOf(css: Record<string, string>): CellFmt | null {
  const f: CellFmt = {}, deco = `${css["text-decoration"] ?? ""} ${css["text-decoration-line"] ?? ""}`, bg = hexOf(css["background-color"] ?? css.background ?? ""), ink = hexOf(css.color ?? "");
  if (/bold|[6-9]00/.test(css["font-weight"] ?? "")) f.b = 1;
  if (css["font-style"] === "italic") f.i = 1;
  if (deco.includes("underline")) f.u = 1;
  if (deco.includes("line-through")) f.s = 1;
  if (bg && bg !== "#ffffff") f.bg = bg;
  if (ink && ink !== "#000000") f.tc = ink;
  const al = css["text-align"], va = css["vertical-align"];
  if (al === "center" || al === "right" || al === "left") f.al = al[0] as "l";
  if (va === "middle" || va === "top") f.va = va[0] as "t";
  const size = /^([\d.]+)(pt|px)$/.exec(css["font-size"] ?? "");
  if (size) { const n = Math.round(size[2] === "px" ? +size[1]! * 0.75 : +size[1]!); if (n !== 10 && n !== 11 && n >= 6 && n <= 72) f.fs = n; }
  const ff = Object.entries(FONTS).find(([k, [name]]) => k !== "arial" && (css["font-family"] ?? "").toLowerCase().includes(name.toLowerCase()));
  if (ff) f.ff = ff[0];
  if (/pre-wrap|normal/.test(css["white-space"] ?? "") && css["overflow-wrap"]) f.w = 1;
  let line = "";
  const bd = SIDES.filter(([, s]) => { const v = css[`border-${s}`] ?? css.border ?? ""; if (!/solid|dashed|dotted|double/.test(v) || /^0/.test(v) || /#ccc(ccc)?\b|rgb\(204/i.test(v)) return false; line = v; return true; }).map(([k]) => k).join("");
  if (bd) { f.bd = bd; if (/dashed/.test(line)) f.bs = 3; else if (/dotted/.test(line)) f.bs = 4; else if (/double/.test(line)) f.bs = 5; else if (/(^|\s)([2-9]px|1\.5pt|2)/.test(line)) f.bs = 2; const c = hexOf(/#[0-9a-f]{3,6}|rgba?\([^)]*\)/i.exec(line)?.[0] ?? ""); if (c && c !== "#000000") f.bc = c; }
  return Object.keys(f).length ? f : null;
}
const cssOf = (t: string) => Object.fromEntries(t.split(";").flatMap((x) => { const i = x.indexOf(":"); return i > 0 ? [[x.slice(0, i).trim().toLowerCase(), x.slice(i + 1).trim()]] : []; }));

// Google Sheets writes a copied formula by distance, like =R[-1]C[0]*2. Here it's read as if copied from row 1001 and
// column 31, so pasting moves it like any other. One that uses another file's tab, or a function we don't have, stays its value.
const FAR = { r: 1000, c: 30 };
function fromR1C1(t: string, r: number, c: number): string | null {
  if (t.includes("!") || t.length > 2000) return null;
  let ok = true;
  const f = t.split(/("(?:[^"]|"")*")/).map((x, i) => (i % 2 ? x : x.replace(/(?<![\w.])R(?:\[(-?\d+)\]|(\d+))?C(?:\[(-?\d+)\]|(\d+))?(?![\w.(])/g, (_m, dr?: string, ar?: string, dc?: string, ac?: string) => {
    const y = ar ? +ar - 1 : r + +(dr ?? 0), z = ac ? +ac - 1 : c + +(dc ?? 0);
    if (y < 0 || y > 1999 || z < 0 || z > 59) ok = false;
    const [, col, row] = /^([A-Z]+)(\d+)$/.exec(cellName(Math.max(0, y), Math.max(0, z)))!;
    return `${ac ? "$" : ""}${col}${ar ? "$" : ""}${row}`;
  }))).join("");
  return ok && formulaKnown(f) ? f : null;
}

export function fromHtml(html: string): Pasted | null {
  if (!/<table/i.test(html)) return null;
  const doc = new DOMParser().parseFromString(html, "text/html"), tables = doc.querySelectorAll("table");
  if (tables.length !== 1) return null;
  // Excel keeps its looks in named styles.
  const named: Record<string, Record<string, string>> = {};
  for (const st of doc.querySelectorAll("style")) for (const m of (st.textContent ?? "").matchAll(/\.([\w-]+)\s*\{([^}]*)\}/g)) named[m[1]!] = { ...named[m[1]!], ...cssOf(m[2]!) };
  const rows: Cell[][] = [], g: Area[] = [], taken = new Set<string>();
  [...tables[0]!.rows].slice(0, 2000).forEach((tr, r) => {
    const row = (rows[r] ??= []);
    let c = 0;
    for (const td of tr.cells) {
      while (taken.has(`${r}:${c}`)) c++;
      if (c >= 60) break;
      const inner = td.children.length === 1 && td.textContent === td.children[0]!.textContent ? (td.children[0] as HTMLElement).getAttribute("style") ?? "" : "";
      const css = { ...Object.assign({}, ...[...td.classList].map((x) => named[x] ?? {})), ...cssOf(td.getAttribute("style") ?? ""), ...(td.getAttribute("bgcolor") ? { background: td.getAttribute("bgcolor")! } : {}), ...cssOf(inner) } as Record<string, string>;
      if (td.querySelector("b, strong") || td.tagName === "TH") css["font-weight"] ??= "700";
      for (const br of td.querySelectorAll("br")) br.replaceWith("\n");
      const f = looksOf(css), href = td.querySelector("a")?.getAttribute("href"), ln = href ? linkOf(href) : null;
      const r1c1 = td.getAttribute("data-sheets-formula"), formula = r1c1 ? fromR1C1(r1c1, FAR.r + r, FAR.c + c) : null;
      row[c] = { ...(formula ? { formula } : {}), t: (td.textContent ?? "").replace(/\u00a0/g, " ").replace(/[ \t]*\n[ \t]*/g, "\n").trim(), f: ln ? { ...f, ln } : f, r: -1, c: -1 };
      const rs = Math.min(td.rowSpan || 1, 2000), cs = Math.min(td.colSpan || 1, 60);
      if (rs > 1 || cs > 1) { g.push([r, c, r + rs - 1, c + cs - 1]); for (let y = 0; y < rs; y++) for (let x = 0; x < cs; x++) if (y || x) taken.add(`${r + y}:${c + x}`); }
      c += cs;
    }
  });
  const wide = Math.max(0, ...rows.map((x) => x.length), ...g.map((x) => x[3] + 1));
  while (rows.length < Math.max(0, ...g.map((x) => x[2] + 1))) rows.push([]);
  return wide ? { rows: rows.map((row) => Array.from({ length: wide }, (_, i) => row[i] ?? { t: "", f: null, r: -1, c: -1 })), g } : null;
}
export function fromClipboard(text: string, html: string): Pasted | null {
  const plain = text ? fromTsv(text) : null, rich = html ? fromHtml(html) : null;
  if (rich) {
    // The plain words are the better text when the two agree on the size (a cell's line breaks, long numbers).
    if (plain && plain.length === rich.rows.length) rich.rows.forEach((row, r) => row.forEach((x, c) => { if (plain[r]![c] !== undefined && plain[r]!.length === row.length) x.t = plain[r]![c]!; }));
    rich.rows.forEach((row, r) => row.forEach((x, c) => { if (x.formula) Object.assign(x, { v: x.t, t: x.formula, r: FAR.r + r, c: FAR.c + c }); }));
    return rich;
  }
  return plain ? { rows: plain.map((row) => row.map((t) => ({ t, f: undefined, r: -1, c: -1 }))), g: [] } : null;
}
