// Writing tools shared by the website, the server and the phone app: counts, application limits, the "before you
// copy" check, a word-by-word compare and simple checks. Pure functions only (no DOM, no server code).
const countWords = (t: string) => (t.trim() ? t.trim().split(/\s+/).length : 0);

// ---------------------------------------------------------------------------
// Counts
// ---------------------------------------------------------------------------

const countNoSpaces = (t: string) => t.replace(/\s/g, "").length;
export const counts = (t: string) => ({ words: countWords(t), chars: t.length, noSpaces: countNoSpaces(t) });
const n = (x: number) => x.toLocaleString("en-US");
// "157 words · 875 characters · 719 without spaces"
export const countLine = (t: string) => {
  const c = counts(t);
  return `${n(c.words)} word${c.words === 1 ? "" : "s"} · ${n(c.chars)} character${c.chars === 1 ? "" : "s"} · ${n(c.noSpaces)} without spaces`;
};

// ---------------------------------------------------------------------------
// Application limits
// ---------------------------------------------------------------------------

// The limits people check one essay against, by the limit the piece already has. Characters include spaces.
const FITS: Record<string, [string, number][]> = {
  "chars:5300": [["AMCAS", 5300], ["AACOMAS", 5300], ["TMDSAS", 5000]],
  "chars:700": [["AMCAS", 700], ["AACOMAS", 600]],
  "chars:1325": [["AMCAS", 1325]],
  "words:650": [["Common App", 650]],
};
export type Fit = { name: string; max: number; over: number };
export function fitsFor(unit: string, limit: number, text: string): Fit[] {
  const list = FITS[`${unit}:${limit}`];
  if (!list) return [];
  const used = unit === "words" ? countWords(text) : text.length;
  return list.map(([name, max]) => ({ name, max, over: Math.max(0, used - max) }));
}

export const LIMIT_PRESETS: { group: string; items: { n: number; unit: "chars" | "words"; label: string }[] }[] = [
  {
    group: "Common Secondary Limits",
    items: [
      { n: 1000, unit: "chars", label: "1,000 Characters" },
      { n: 1500, unit: "chars", label: "1,500 Characters" },
      { n: 2000, unit: "chars", label: "2,000 Characters" },
      { n: 2500, unit: "chars", label: "2,500 Characters" },
      { n: 3000, unit: "chars", label: "3,000 Characters" },
      { n: 150, unit: "words", label: "150 Words" },
      { n: 250, unit: "words", label: "250 Words" },
      { n: 300, unit: "words", label: "300 Words" },
      { n: 500, unit: "words", label: "500 Words" },
    ],
  },
  {
    group: "Primary Applications",
    items: [
      { n: 5300, unit: "chars", label: "AMCAS / AACOMAS Personal Statement · 5,300 Characters" },
      { n: 5000, unit: "chars", label: "TMDSAS Personal Statement · 5,000 Characters" },
      { n: 2500, unit: "chars", label: "TMDSAS Personal Characteristics · 2,500 Characters" },
      { n: 700, unit: "chars", label: "AMCAS Activity Description · 700 Characters" },
      { n: 1325, unit: "chars", label: "AMCAS Most Meaningful · 1,325 Characters" },
      { n: 600, unit: "chars", label: "AACOMAS Experience Description · 600 Characters" },
      { n: 650, unit: "words", label: "Common App Essay · 650 Words" },
    ],
  },
];

// ---------------------------------------------------------------------------
// Before you copy: characters that can turn into odd symbols in an application, and the fix
// ---------------------------------------------------------------------------

type Rule = { key: string; re: RegExp; to: string; name: string; show: string; why: string };
const RULES: Rule[] = [
  { key: "quotes", re: /[“”„‟″]/g, to: '"', name: "Curly Double Quotes", show: "“ ”", why: "Some application sites turn these into odd symbols. Swapped for straight quotes \"." },
  { key: "apos", re: /[‘’‚‛′]/g, to: "'", name: "Curly Apostrophes", show: "’", why: "Swapped for a straight apostrophe '." },
  { key: "em", re: /—/g, to: "--", name: "Long Dashes", show: "—", why: "Swapped for two hyphens --." },
  { key: "en", re: /–/g, to: "-", name: "Short Dashes", show: "–", why: "Swapped for a hyphen -." },
  { key: "ellipsis", re: /…/g, to: "...", name: "The One-Character Ellipsis", show: "…", why: "Swapped for three periods ..." },
  { key: "spaces", re: /[  -   　]/g, to: " ", name: "Hidden Special Spaces", show: "", why: "Usually come from Word or Google Docs. Swapped for normal spaces." },
  { key: "invisible", re: /[​-‍﻿]/g, to: "", name: "Invisible Characters", show: "", why: "Removed. They can count against the limit." },
  { key: "double", re: / {2,}/g, to: " ", name: "Double Spaces", show: "", why: "Swapped for one space." },
];
// Anything else outside plain letters (accented letters are fine): flagged for the writer to check by hand.
const BY_HAND = /[^\x00-\x7FÀ-ſ“”„‟″‘’‚‛′—–…  -‍  　﻿]/gu;

export type Issue = { key: string; name: string; show: string; why: string; count: number; byHand?: boolean };

const ENTITIES: Record<string, string> = { "&nbsp;": " ", "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&#x27;": "'" };
const decode = (s: string) => s.replace(/&(nbsp|amp|lt|gt|quot|#39|#x27);/g, (m) => ENTITIES[m] ?? m);
const encode = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/ /g, "&nbsp;");
// The text parts of simple html (tags kept apart), for checking and fixing without touching the tags.
const parts = (html: string) => html.split(/(<[^>]*>)/g);
const EMPTY_P = /<p(?: class="[^"]*")?>(?:\s|&nbsp;|<br\s*\/?>)*<\/p>/gi;

export function findIssues(htmls: string[]): Issue[] {
  const text = htmls.map((h) => parts(h).filter((p) => !p.startsWith("<")).map(decode).join("")).join("\n");
  const out: Issue[] = [];
  for (const r of RULES) {
    const m = text.match(r.re);
    if (m) out.push({ key: r.key, name: r.name, show: r.show, why: r.why, count: m.length });
  }
  // A blank paragraph between two others is an extra blank line (a single empty draft doesn't count).
  const blanks = htmls.reduce((k, h) => k + ((h.trim().replace(/^(?:<p>(?:\s|&nbsp;|<br\s*\/?>)*<\/p>)+|(?:<p>(?:\s|&nbsp;|<br\s*\/?>)*<\/p>)+$/gi, "").match(EMPTY_P) ?? []).length), 0);
  if (blanks) out.push({ key: "blank", name: "Extra Blank Lines", show: "", why: "Removed. Paragraphs stay.", count: blanks });
  const hand = [...new Set(text.match(BY_HAND) ?? [])];
  if (hand.length) out.push({ key: "hand", name: "Symbols to Check by Hand", show: hand.slice(0, 12).join(" "), why: "Bullets, emoji and symbols may not come through. Change or remove them yourself.", count: hand.length, byHand: true });
  return out;
}
export const fixable = (issues: Issue[]) => issues.filter((i) => !i.byHand);

export function fixHtml(html: string): string {
  const fixed = parts(html)
    .map((p) => {
      if (p.startsWith("<")) return p;
      let t = decode(p);
      for (const r of RULES) t = t.replace(r.re, r.to);
      return encode(t);
    })
    .join("");
  const noBlank = fixed.replace(EMPTY_P, "");
  return noBlank.trim() ? noBlank : "<p></p>";
}
export function fixText(text: string): string {
  let t = text;
  for (const r of RULES) t = t.replace(r.re, r.to);
  return t.replace(/\n{3,}/g, "\n\n");
}

// ---------------------------------------------------------------------------
// Compare: a word-by-word difference between two versions
// ---------------------------------------------------------------------------

export type DiffPart = { t: "same" | "add" | "del"; s: string };
export function wordDiff(a: string, b: string): DiffPart[] {
  const A = a.match(/\S+\s*/g) ?? [], B = b.match(/\S+\s*/g) ?? [];
  const key = (s: string) => s.trim();
  const out: DiffPart[] = [];
  const push = (t: DiffPart["t"], s: string) => {
    const last = out[out.length - 1];
    if (last && last.t === t) last.s += s;
    else out.push({ t, s });
  };
  // Very long pieces: keep it cheap.
  if (A.length * B.length > 4_000_000) {
    push("del", a);
    push("add", b);
    return out;
  }
  // Same start and end are skipped before the table.
  let s = 0;
  while (s < A.length && s < B.length && key(A[s]!) === key(B[s]!)) push("same", B[s++]!);
  let ea = A.length, eb = B.length;
  const tail: string[] = [];
  while (ea > s && eb > s && key(A[ea - 1]!) === key(B[eb - 1]!)) tail.unshift(B[--eb]!), ea--;
  const n1 = ea - s, n2 = eb - s;
  const L: Int32Array[] = Array.from({ length: n1 + 1 }, () => new Int32Array(n2 + 1));
  for (let i = n1 - 1; i >= 0; i--) for (let j = n2 - 1; j >= 0; j--) L[i]![j] = key(A[s + i]!) === key(B[s + j]!) ? L[i + 1]![j + 1]! + 1 : Math.max(L[i + 1]![j]!, L[i]![j + 1]!);
  let i = 0, j = 0;
  while (i < n1 && j < n2) {
    if (key(A[s + i]!) === key(B[s + j]!)) push("same", B[s + j]!), i++, j++;
    else if (L[i + 1]![j]! >= L[i]![j + 1]!) push("del", A[s + i++]!);
    else push("add", B[s + j++]!);
  }
  while (i < n1) push("del", A[s + i++]!);
  while (j < n2) push("add", B[s + j++]!);
  for (const w of tail) push("same", w);
  return out;
}
export const diffSize = (d: DiffPart[]) => ({
  added: d.filter((p) => p.t === "add").reduce((k, p) => k + countWords(p.s), 0),
  removed: d.filter((p) => p.t === "del").reduce((k, p) => k + countWords(p.s), 0),
});

// ---------------------------------------------------------------------------
// Simple checks (no AI)
// ---------------------------------------------------------------------------

const STOP = new Set(
  "about after again also because been before being both could each even every from have here into just like made make many more most much must only other over really same should since some such than that their them then there these they this those through very want well were what when where which while will with would your yours year years cannot".split(" "),
);
const FILLER = ["very", "really", "just", "actually", "truly", "basically", "quite", "extremely", "incredibly", "definitely", "literally"];
export type Checks = { repeated: [string, number][]; sentences: number; startsWithI: string[]; long: string[]; filler: [string, number][] };
export function simpleChecks(text: string): Checks {
  const sentences = (text.match(/[^.!?\n]+[.!?]*/g) ?? []).map((x) => x.trim()).filter((x) => countWords(x) > 0);
  const freq = new Map<string, number>();
  for (const raw of text.toLowerCase().match(/[a-z’']+/g) ?? []) {
    const w = raw.replace(/[’']s$/, "").replace(/^['’]|['’]$/g, "");
    if (w.length > 3 && !STOP.has(w)) freq.set(w, (freq.get(w) ?? 0) + 1);
  }
  const lower = text.toLowerCase();
  return {
    repeated: [...freq].filter(([, k]) => k >= 3).sort((a, b) => b[1] - a[1]).slice(0, 10),
    sentences: sentences.length,
    startsWithI: sentences.filter((x) => /^(I|I’m|I'm|I’ve|I've|I’d|I'd|I’ll|I'll|My)\b/.test(x)),
    long: sentences.filter((x) => countWords(x) > 35),
    filler: FILLER.map((f): [string, number] => [f, (lower.match(new RegExp(`\\b${f}\\b`, "g")) ?? []).length]).filter(([, k]) => k > 0),
  };
}
