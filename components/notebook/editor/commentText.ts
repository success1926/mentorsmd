import type { Node as PMNode } from "@tiptap/pm/model";

// Finding a comment's words in the writing. The text here is the same as the server's (anchorOf in lib/writing.ts):
// one space for every run of spaces, line breaks (Shift+Enter) and new paragraphs, and none at the start.

export type Highlight = { id: string; quote: string; anchor: number };
export type Picked = { quote: string; anchor: number };

export const oneLine = (t: string) => t.replace(/\s+/g, " ");

// The document's text with a position for every character (-1 for the space between two blocks or lines).
export function textIndex(doc: PMNode) {
  let text = "";
  const map: number[] = [];
  let space = true; // the last character was a space (or nothing yet)
  const add = (t: string, pos: number) => {
    for (let i = 0; i < t.length; i++) {
      const blank = /\s/.test(t[i]);
      if (blank && space) continue;
      text += blank ? " " : t[i];
      map.push(pos < 0 ? -1 : pos + i);
      space = blank;
    }
  };
  doc.descendants((node, pos) => {
    if (node.isTextblock || node.type.name === "hardBreak") add("\n", -1);
    else if (node.isText && node.text) add(node.text, pos);
    return true;
  });
  return { text, map };
}

// The selected words and where they start, or null when only spaces are selected.
export function pickWords(doc: PMNode, from: number, to: number): Picked | null {
  const quote = doc.textBetween(from, to, "\n", (n) => (n.type.name === "hardBreak" ? "\n" : "")).trim();
  if (!quote) return null;
  const { text, map } = textIndex(doc);
  return { quote, anchor: Math.max(0, map.findIndex((p, i) => p >= from && text[i] !== " ")) };
}

// Where a comment's words are now: the match closest to where they were when the comment was made.
export function findRanges(doc: PMNode, h: Highlight, idx = textIndex(doc)): [number, number][] | null {
  const quote = oneLine(h.quote).trim();
  if (!quote) return null;
  let best = -1;
  for (let i = idx.text.indexOf(quote); i >= 0; i = idx.text.indexOf(quote, i + 1)) if (best < 0 || Math.abs(i - h.anchor) < Math.abs(best - h.anchor)) best = i;
  if (best < 0) return null;
  const out: [number, number][] = [];
  let start = -1, prev = -1;
  for (let i = best; i < best + quote.length; i++) {
    const p = idx.map[i]!;
    if (p < 0 || (prev >= 0 && p !== prev + 1)) {
      if (start >= 0) out.push([start, prev + 1]);
      start = p < 0 ? -1 : p;
    } else if (start < 0) start = p;
    prev = p < 0 ? -1 : p;
  }
  if (start >= 0 && prev >= 0) out.push([start, prev + 1]);
  return out.length ? out : null;
}
