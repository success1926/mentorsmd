import { Extension, type Editor } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

// Find and Replace in a document (Dec 22). Matches are only marked on screen, never saved. Words split over two
// paragraphs aren't matched, the same as Google Docs.

export type FindState = { q: string; exact: boolean; at: number; hits: [number, number][] };
const NONE: FindState = { q: "", exact: false, at: 0, hits: [] };
const KEY = new PluginKey<FindState>("findWords");

function hitsOf(doc: PMNode, q: string, exact: boolean): [number, number][] {
  if (!q) return [];
  const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/['’‘]/g, "['’‘]").replace(/["“”]/g, "[\"“”]").replace(/ /g, "[ \\u00a0]"), exact ? "g" : "gi");
  const out: [number, number][] = [];
  doc.descendants((n, pos) => {
    if (!n.isTextblock) return true;
    // One letter for a line break, so every letter here is one step in the document.
    const text = n.textBetween(0, n.content.size, undefined, "\ufffc");
    for (const m of text.matchAll(re)) out.push([pos + 1 + m.index, pos + 1 + m.index + m[0].length]);
    return false;
  });
  return out;
}

export const FindWords = Extension.create({
  name: "findWords",
  addProseMirrorPlugins() {
    return [
      new Plugin<FindState>({
        key: KEY,
        state: {
          init: () => NONE,
          apply(tr, old): FindState {
            const meta = tr.getMeta(KEY) as Partial<FindState> | undefined;
            if (!meta && (!tr.docChanged || !old.q)) return old;
            const next = { ...old, ...meta };
            const hits = tr.docChanged || (meta && ("q" in meta || "exact" in meta)) ? hitsOf(tr.doc, next.q, next.exact) : old.hits;
            return { ...next, hits, at: Math.max(0, Math.min(next.at, hits.length - 1)) };
          },
        },
        props: {
          decorations: (state) => {
            const f = KEY.getState(state);
            return f?.hits.length ? DecorationSet.create(state.doc, f.hits.map(([a, b], i) => Decoration.inline(a, b, { class: i === f.at ? "rx-hit on" : "rx-hit" }))) : DecorationSet.empty;
          },
        },
      }),
    ];
  },
});

export const findState = (e: Editor): FindState => KEY.getState(e.state) ?? NONE;
const show = (e: Editor) => requestAnimationFrame(() => e.view.dom.querySelector(".rx-hit.on")?.scrollIntoView({ block: "center", behavior: "smooth" }));
// A new search starts at the first match after the cursor.
export function findFor(e: Editor, q: string, exact: boolean) {
  const at = hitsOf(e.state.doc, q, exact).findIndex(([a]) => a >= e.state.selection.from);
  e.view.dispatch(e.state.tr.setMeta(KEY, { q, exact, at: Math.max(0, at) }));
  if (q) show(e);
}
export function findStep(e: Editor, by: 1 | -1) {
  const f = findState(e);
  if (!f.hits.length) return;
  e.view.dispatch(e.state.tr.setMeta(KEY, { at: (f.at + by + f.hits.length) % f.hits.length }));
  show(e);
}
export function replaceOne(e: Editor, words: string) {
  const f = findState(e), hit = f.hits[f.at];
  if (!hit) return;
  const tr = words ? e.state.tr.insertText(words, hit[0], hit[1]) : e.state.tr.delete(hit[0], hit[1]);
  // On to the next one after it, so words that contain what was searched for aren't replaced again.
  const next = hitsOf(tr.doc, f.q, f.exact).findIndex(([a]) => a >= hit[0] + words.length);
  e.view.dispatch(tr.setMeta(KEY, { at: Math.max(0, next) }));
  show(e);
}
export function replaceAll(e: Editor, words: string): number {
  const { hits } = findState(e), tr = e.state.tr;
  for (const [a, b] of [...hits].reverse()) { if (words) tr.insertText(words, a, b); else tr.delete(a, b); }
  if (hits.length) e.view.dispatch(tr);
  return hits.length;
}
