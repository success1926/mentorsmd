// Writing tools shared by the website, the server and the phone app: counts, application limits and a
// word-by-word compare. Pure functions only (no DOM, no server code).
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
