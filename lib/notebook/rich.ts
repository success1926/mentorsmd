// The formatting the Word-style toolbar can add to an essay or document (the same code as AdmitMD's).
// Everything is a fixed class name (never a style), so the server's sanitizer keeps exactly these and drops the rest,
// and each theme draws its own color. Shared by the editor, the sanitizers and the Word and PDF downloads.
// No server-only code here.

export const INKS = ["gray", "red", "orange", "green", "blue", "purple"] as const;
export const MARKERS = ["yellow", "green", "blue", "pink", "orange", "purple"] as const;
export const SIZES = ["small", "large", "huge"] as const;
export const ALIGNS = ["center", "right", "justify"] as const;
export const MAX_INDENT = 6;
// Line spacing (Dec 22), by the class it's saved as: rt-ls-150 is 1.5.
export const LINE_SPACING = { "100": 1, "115": 1.15, "150": 1.5, "200": 2 } as const;
export type LineSpacing = keyof typeof LINE_SPACING;
export type Ink = (typeof INKS)[number];
export type Marker = (typeof MARKERS)[number];
export type TextSize = (typeof SIZES)[number];
export type Align = (typeof ALIGNS)[number];

// What the downloads use (the page itself uses richText.css, which also has the dark colors).
export const INK_HEX: Record<Ink, string> = { gray: "5F6B64", red: "B3261E", orange: "B45309", green: "1F7A4D", blue: "1D4ED8", purple: "7E22CE" };
export const MARKER_HEX: Record<Marker, string> = { yellow: "FFF3A3", green: "CDEFD5", blue: "D3E5FF", pink: "FFD9E3", orange: "FFE0BF", purple: "E9DBFF" };
// Points in a download where normal text is 11.
export const SIZE_PT: Record<TextSize, number> = { small: 9, large: 14, huge: 18 };

const has = <T extends string>(list: readonly T[], x: string): x is T => (list as readonly string[]).includes(x);
// The one value of a kind in a class list ("rt-ink-red rt-size-large"), or null.
export function fromClass(cls: string | null | undefined, kind: "ink" | "hl" | "size" | "al" | "in" | "ls"): string | null {
  const m = new RegExp(`(?:^|\\s)rt-${kind}-([a-z0-9]+)(?:\\s|$)`).exec(cls ?? "");
  const v = m?.[1];
  if (!v) return null;
  if (kind === "ink") return has(INKS, v) ? v : null;
  if (kind === "hl") return has(MARKERS, v) ? v : null;
  if (kind === "size") return has(SIZES, v) ? v : null;
  if (kind === "al") return has(ALIGNS, v) ? v : null;
  if (kind === "ls") return Object.hasOwn(LINE_SPACING, v) ? v : null;
  return /^[1-9]$/.test(v) && Number(v) <= MAX_INDENT ? v : null;
}

const BLOCK = [...ALIGNS.map((a) => `rt-al-${a}`), ...Array.from({ length: MAX_INDENT }, (_, i) => `rt-in-${i + 1}`), ...Object.keys(LINE_SPACING).map((x) => `rt-ls-${x}`)];
const LINK_OK = /^(https?:|mailto:|tel:)/i;
// Web addresses typed without https:// get it; anything that isn't a normal link is refused.
export function cleanLink(u: string): string | null {
  const t = u.trim();
  if (!t) return null;
  if (LINK_OK.test(t)) return t;
  return /^[a-z][a-z0-9+.-]*:/i.test(t) ? null : `https://${t}`;
}

// A checklist line holds its words in a <div> next to its box. Without it, the box's own line goes and the words stay.
export const richInput = (html: string) => html.replace(/<\/label>\s*<div>/gi, "</label>");

// For sanitize-html (give it richInput(html)). heads: which headings a document may keep (h1 becomes the first of them when it isn't one).
export function richSanitize(heads: string[], extra: { tags?: string[] } = {}) {
  const up = heads[0]!;
  const t: Record<string, string> = { b: "strong", i: "em", strike: "s", del: "s" };
  for (const h of ["h1", "h2", "h3", "h4", "h5", "h6"]) if (!heads.includes(h)) t[h] = h === "h1" ? up : "p";
  if (!extra.tags?.includes("blockquote")) t.blockquote = t.div = "p";
  return {
    allowedTags: ["p", "br", "strong", "em", "u", "s", "ul", "ol", "li", "span", "mark", "a", "table", "tbody", "tr", "th", "td", ...heads, ...(extra.tags ?? [])],
    allowedAttributes: { a: ["href", "target", "rel"], ul: ["data-type"], li: ["data-type", "data-checked"], td: ["colspan", "rowspan", "colwidth"], th: ["colspan", "rowspan", "colwidth"] },
    allowedClasses: {
      span: [...INKS.map((x) => `rt-ink-${x}`), ...SIZES.map((x) => `rt-size-${x}`)],
      mark: MARKERS.map((x) => `rt-hl-${x}`),
      p: BLOCK,
      ...Object.fromEntries(heads.map((h) => [h, BLOCK])),
    },
    allowedSchemes: ["http", "https", "mailto", "tel"],
    allowProtocolRelative: false,
    transformTags: {
      ...t,
      a: (_tag: string, at: Record<string, string>) => ({ tagName: "a", attribs: { ...(LINK_OK.test((at.href ?? "").trim()) ? { href: at.href!.trim(), target: "_blank", rel: "noopener noreferrer nofollow" } : {}) } as Record<string, string> }),
    },
  };
}

// ---------------------------------------------------------------------------
// For the downloads: saved html as blocks of runs. The html came through the sanitizer, so it's simple and well formed.
// ---------------------------------------------------------------------------

export type Run = { text: string; bold?: boolean; italic?: boolean; underline?: boolean; strike?: boolean; ink?: Ink; marker?: Marker; size?: TextSize; href?: string };
export type RichBlock = { tag: "p" | "h1" | "h2" | "h3" | "li"; runs: Run[]; align?: Align; indent?: number; spacing?: number; list?: "ul" | "ol" | "task"; level?: number; n?: number; done?: boolean };

const ENT: Record<string, string> = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", "#x27": "'", apos: "'" };
export const decodeText = (s: string) => s.replace(/&(nbsp|amp|lt|gt|quot|apos|#39|#x27);/g, (_, k: string) => ENT[k] ?? _);
const attrOf = (tag: string, name: string) => new RegExp(`\\b${name}="([^"]*)"`, "i").exec(tag)?.[1] ?? "";

export function richBlocks(html: string): RichBlock[] {
  const out: RichBlock[] = [];
  const marks: { tag: string; run: Partial<Run> }[] = [];
  const lists: { kind: "ul" | "ol" | "task"; n: number }[] = [];
  let li: { used: boolean; done?: boolean } | null = null;
  const liStack: ({ used: boolean; done?: boolean } | null)[] = [];
  let cur: RichBlock | null = null;
  const open = (tag: RichBlock["tag"], raw = "") => {
    const cls = attrOf(raw, "class");
    const top = lists[lists.length - 1];
    const b: RichBlock = { tag, runs: [] };
    const al = fromClass(cls, "al"), ind = fromClass(cls, "in");
    if (al) b.align = al as Align;
    if (ind) b.indent = Number(ind);
    const ls = fromClass(cls, "ls");
    if (ls) b.spacing = LINE_SPACING[ls as LineSpacing];
    if (top && li) {
      b.list = top.kind;
      b.level = lists.length - 1;
      if (!li.used) {
        b.tag = tag === "p" ? "li" : tag;
        b.n = top.n;
        b.done = li.done;
        li.used = true;
      } else b.indent = (b.indent ?? 0) + lists.length;
      if (b.tag !== "li") delete b.list;
    }
    cur = b;
    out.push(b);
  };
  for (const t of (html || "").match(/<[^>]*>|[^<]+/g) ?? []) {
    if (!t.startsWith("<")) {
      if (!t.trim() && !cur) continue;
      if (!cur) open("p");
      const run: Run = { text: decodeText(t) };
      for (const m of marks) Object.assign(run, m.run);
      cur!.runs.push(run);
      continue;
    }
    const m = /^<(\/?)([a-z0-9]+)/i.exec(t);
    if (!m) continue;
    const close = !!m[1], tag = m[2]!.toLowerCase();
    if (tag === "br") { if (!cur) open("p"); cur!.runs.push({ text: "\n" }); continue; }
    if (tag === "ul" || tag === "ol") {
      cur = null;
      if (close) lists.pop();
      else lists.push({ kind: attrOf(t, "data-type") === "taskList" ? "task" : tag, n: 0 });
      continue;
    }
    if (tag === "li") {
      cur = null;
      if (close) li = liStack.pop() ?? null;
      else {
        liStack.push(li);
        li = { used: false, ...(attrOf(t, "data-checked") ? { done: attrOf(t, "data-checked") === "true" } : {}) };
        const top = lists[lists.length - 1];
        if (top) top.n++;
      }
      continue;
    }
    if (/^(p|h[1-6]|blockquote|div)$/.test(tag)) {
      if (close) cur = null;
      else if (tag !== "blockquote" && tag !== "div") open(tag === "p" ? "p" : tag === "h1" ? "h1" : tag === "h2" ? "h2" : "h3", t);
      continue;
    }
    if (close) {
      for (let i = marks.length - 1; i >= 0; i--) if (marks[i]!.tag === tag) { marks.splice(i, 1); break; }
      continue;
    }
    const cls = attrOf(t, "class");
    const run: Partial<Run> =
      tag === "strong" || tag === "b" ? { bold: true } : tag === "em" || tag === "i" ? { italic: true } : tag === "u" ? { underline: true } : tag === "s" ? { strike: true }
      : tag === "mark" ? { marker: (fromClass(cls, "hl") ?? "yellow") as Marker }
      : tag === "a" ? { href: decodeText(attrOf(t, "href")) }
      : tag === "span" ? { ...(fromClass(cls, "ink") ? { ink: fromClass(cls, "ink") as Ink } : {}), ...(fromClass(cls, "size") ? { size: fromClass(cls, "size") as TextSize } : {}) } : {};
    if (/^(strong|b|em|i|u|s|mark|a|span)$/.test(tag)) marks.push({ tag, run });
  }
  return out;
}

// The same, with each table kept as a table (the downloads draw it). A table inside a table's cell is read as its words.
export type RichCell = { head: boolean; span: number; down: number; width: number; blocks: RichBlock[] };
export type RichPart = RichBlock | { rows: RichCell[][] };
export function richParts(html: string): RichPart[] {
  const out: RichPart[] = [];
  let from = 0, depth = 0, start = 0;
  for (const m of (html || "").matchAll(/<(\/?)table\b[^>]*>/gi)) {
    if (!m[1]) { if (!depth++) { out.push(...richBlocks(html.slice(from, m.index))); start = m.index + m[0].length; } continue; }
    if (!depth || --depth) continue;
    out.push({ rows: tableRows(html.slice(start, m.index)) });
    from = m.index + m[0].length;
  }
  out.push(...richBlocks(html.slice(from)));
  return out;
}
function tableRows(html: string): RichCell[][] {
  const rows: RichCell[][] = [];
  let depth = 0, cell: RichCell | null = null, start = 0;
  for (const m of html.matchAll(/<(\/?)(table|tr|t[dh])\b[^>]*>/gi)) {
    const close = !!m[1], tag = m[2]!.toLowerCase(), end = m.index + m[0].length;
    if (tag === "table") { depth += close ? -1 : 1; continue; }
    if (depth) continue;
    if (tag === "tr") { if (!close) rows.push([]); continue; }
    if (!close) { cell = { head: tag === "th", span: Number(attrOf(m[0], "colspan")) || 1, down: Number(attrOf(m[0], "rowspan")) || 1, width: attrOf(m[0], "colwidth").split(",").reduce((n, x) => n + (Number(x) || 0), 0), blocks: [] }; start = end; }
    else if (cell) { cell.blocks = richBlocks(html.slice(start, m.index)); rows[rows.length - 1]?.push(cell); cell = null; }
  }
  return rows.filter((r) => r.length);
}
