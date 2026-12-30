"use client";

import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { Node as PMNode } from "@tiptap/pm/model";
import { EditorContent, useEditor } from "@tiptap/react";
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from "react";
import { toast } from "../toast";
import { adopt, edit, flush, newest, useLive } from "./liveDoc";
import { richExtensions } from "./richMarks";
import RichToolbar from "./RichToolbar";

// One draft or document in the Notebook. Whoever may edit types (with autosave); everyone else reads. Comments aren't stored in the
// writing: each one keeps its words (quote) and where they started (anchor), and this editor finds and highlights them.
// What's typed goes to ./liveDoc under draftId (a draft's or a file's id), which saves it; whoever shows this editor
// says how (useLiveDoc).

export type Highlight = { id: string; quote: string; anchor: number };
export type Picked = { quote: string; anchor: number };
// find(words): selects the first place those words appear (Checks) and scrolls to it.
// insert(text) (Dec 17): adds text as new paragraphs at the end (or fills an empty draft), saved like typing. false
// when this person can't write here.
export type DraftEditorHandle = { pick: () => Picked | null; flush: () => Promise<boolean>; focusComment: (id: string | null) => void; locate: (id: string) => boolean; find: (words: string) => boolean; insert: (text: string) => boolean };
// The document's text with a position for every character; blocks are joined with "\n" (position -1).
function textIndex(doc: PMNode) {
  let text = "";
  const map: number[] = [];
  let started = false;
  doc.descendants((node, pos) => {
    if (node.isTextblock) {
      if (started) {
        text += "\n";
        map.push(-1);
      }
      started = true;
    }
    if (node.isText && node.text) {
      for (let i = 0; i < node.text.length; i++) map.push(pos + i);
      text += node.text;
    }
    return true;
  });
  // A line break counts as a space, so comments made before the Notebook (their words were saved on one line) are found.
  return { text: oneLine(text), map };
}
const oneLine = (t: string) => t.replace(/\s/g, " ");
// Where a comment's words are now: the match closest to where they were when the comment was made.
function findRanges(doc: PMNode, h: Highlight, idx = textIndex(doc)): [number, number][] | null {
  if (!h.quote) return null;
  let best = -1;
  const quote = oneLine(h.quote);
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

let lastPasteNote = 0;

type HlState = { list: Highlight[]; hot: string | null; set: DecorationSet };
const KEY = new PluginKey<HlState>("wrHighlights");
function build(doc: PMNode, list: Highlight[], hot: string | null) {
  const idx = textIndex(doc);
  const decos: Decoration[] = [];
  for (const h of list) for (const [from, to] of findRanges(doc, h, idx) ?? []) decos.push(Decoration.inline(from, to, { class: h.id === hot ? "wr-hl hot" : "wr-hl", "data-c": h.id }));
  return DecorationSet.create(doc, decos);
}
const Highlights = Extension.create({
  name: "wrHighlights",
  addProseMirrorPlugins() {
    return [
      new Plugin<HlState>({
        key: KEY,
        state: {
          init: (): HlState => ({ list: [], hot: null, set: DecorationSet.empty }),
          apply(tr, old, _o, state): HlState {
            const meta = tr.getMeta(KEY) as { list?: Highlight[]; hot?: string | null } | undefined;
            if (!meta && !tr.docChanged) return old;
            const list = meta?.list ?? old.list, hot = meta && "hot" in meta ? meta.hot ?? null : old.hot;
            return { list, hot, set: build(state.doc, list, hot) };
          },
        },
        props: { decorations: (state) => KEY.getState(state)?.set ?? DecorationSet.empty },
      }),
    ];
  },
});

type Props = {
  draftId: string;
  html: string;
  version: number;
  editable: boolean;
  label: string;
  highlights: Highlight[];
  onText: (text: string) => void;
  onClickComment?: (id: string) => void;
  onComment?: () => void;
  // The right side of the toolbar (comments, font, full screen).
  tools?: React.ReactNode;
};

const LEVELS: (2 | 3)[] = [2, 3];
const DraftEditor = forwardRef<DraftEditorHandle, Props>(function DraftEditor({ draftId, html, version, editable, label, highlights, onText, onClickComment, onComment, tools }, ref) {
  const first = useMemo(() => {
    adopt(draftId, version);
    return newest(draftId, version, { html }).html;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftId]);
  const canEdit = useRef(editable);
  canEdit.current = editable;
  const onC = useRef(onClickComment);
  onC.current = onClickComment;
  const editor = useEditor({
    extensions: [...richExtensions(LEVELS, !editable), Highlights],
    content: first || "<p></p>",
    editable,
    immediatelyRender: false,
    shouldRerenderOnTransaction: true,
    editorProps: {
      // The line being typed stays clear of the page's top bar and the toolbar, which stick to the top.
      scrollThreshold: { top: 130, bottom: 24, left: 0, right: 0 },
      scrollMargin: { top: 140, bottom: 40, left: 0, right: 0 },
      attributes: { class: "wr-page", "aria-label": label, role: "textbox", "aria-multiline": "true", "aria-readonly": editable ? "false" : "true" },
      // Paste from Word or Google Docs keeps paragraphs, headings, lists, links, bold, italics and underline; the server
      // drops the rest. Nov 29: fonts, sizes and colors from outside never come in, and the writer is told (once a
      // minute at most). What's copied inside MentorsMD keeps its colors (they're class names, not styles).
      transformPastedHTML: (h) => {
        if (/font-family|font-size|color:|<font\b/i.test(h) && !/data-pm-slice/.test(h) && Date.now() - lastPasteNote > 60_000) {
          lastPasteNote = Date.now();
          toast("Pasted. Fonts, sizes and colors were matched to the standard look. Bold, italic and paragraphs stay.", { ms: 4200 });
        }
        return h.replace(/<(\/?)h1\b[^>]*>/gi, "<$1h2>").replace(/<(\/?)h[4-6]\b[^>]*>/gi, "<$1p>").replace(/\sstyle="[^"]*"/gi, (m) => (/font-weight:\s*(700|bold)|font-style:\s*italic|underline/.test(m) ? m : ""));
      },
      handleClickOn: (_v, _p, _n, _np, event) => {
        const el = (event.target as HTMLElement).closest?.("[data-c]");
        if (el) onC.current?.(el.getAttribute("data-c")!);
        return false;
      },
    },
    onUpdate: ({ editor: e, transaction }) => {
      onText(e.getText({ blockSeparator: "\n" }));
      // The editor adds an empty line after a list by itself when a document opens: that isn't the person editing.
      if (canEdit.current && transaction.docChanged) edit(draftId, { html: e.isEmpty ? "<p></p>" : e.getHTML() });
    },
    onCreate: ({ editor: e }) => onText(e.getText({ blockSeparator: "\n" })),
  });

  // A newer copy from the server (another window, Fix and Copy) replaces this one unless there are unsaved words. So
  // does "Use the Other Words" (swap).
  const { swap } = useLive(draftId);
  useEffect(() => {
    if (!editor || !adopt(draftId, version)) return;
    editor.commands.setContent(html || "<p></p>", { emitUpdate: false });
    onText(editor.getText({ blockSeparator: "\n" }));
  }, [editor, draftId, html, version, onText]);
  const swapped = useRef(swap);
  useEffect(() => {
    if (!editor || swapped.current === swap) return;
    swapped.current = swap;
    editor.commands.setContent(newest(draftId, 0, { html: "" }).html || "<p></p>", { emitUpdate: false });
    onText(editor.getText({ blockSeparator: "\n" }));
  }, [editor, draftId, swap, onText]);
  useEffect(() => {
    // false: changing this mustn't count as an edit (it would autosave and log "Edited").
    if (editor && editor.isEditable !== editable) editor.setEditable(editable, false);
  }, [editor, editable]);
  useEffect(() => {
    if (editor) editor.view.dispatch(editor.state.tr.setMeta(KEY, { list: highlights }));
  }, [editor, highlights]);
  // Closing it (another draft, a folder, the menu) saves what's left. The words are already in liveDoc.
  useEffect(() => () => void flush(draftId), [draftId]);

  useImperativeHandle(ref, () => ({
    pick: () => {
      if (!editor) return null;
      const { from, to } = editor.state.selection;
      if (from === to) return null;
      const quote = editor.state.doc.textBetween(from, to, "\n");
      if (!quote.trim()) return null;
      const idx = textIndex(editor.state.doc);
      const anchor = Math.max(0, idx.map.findIndex((p) => p >= from));
      return { quote, anchor };
    },
    flush: () => flush(draftId),
    insert: (text) => {
      if (!editor || !canEdit.current || !text.trim()) return false;
      const paras = text.trim().split(/\n+/).map((t) => ({ type: "paragraph", content: [{ type: "text", text: t }] }));
      if (editor.isEmpty) editor.chain().setContent({ type: "doc", content: paras }).focus("end").run();
      else editor.chain().insertContentAt(editor.state.doc.content.size, paras).focus("end").run();
      editor.commands.scrollIntoView();
      return true;
    },
    focusComment: (id) => {
      if (editor) editor.view.dispatch(editor.state.tr.setMeta(KEY, { hot: id }));
    },
    find: (words) => {
      if (!editor || !words.trim()) return false;
      const idx = textIndex(editor.state.doc);
      const at = idx.text.toLowerCase().indexOf(words.trim().toLowerCase());
      if (at < 0) return false;
      const from = idx.map.slice(at).find((p) => p >= 0);
      const end = at + words.trim().length - 1;
      let to = -1;
      for (let i = end; i >= at; i--) if (idx.map[i]! >= 0) { to = idx.map[i]! + 1; break; }
      if (from === undefined || to < 0) return false;
      editor.chain().focus().setTextSelection({ from, to }).scrollIntoView().run();
      return true;
    },
    locate: (id) => {
      const el = editor?.view.dom.querySelector(`[data-c="${id}"]`);
      el?.scrollIntoView({ block: "nearest", behavior: "smooth" });
      return !!el;
    },
  }));

  if (!editor) return <div className="wr-page" aria-busy="true" />;
  return (
    <div className="wr-editor">
      {(editable || tools || onComment) && <RichToolbar editor={editor} editable={editable} levels={LEVELS} onComment={onComment} end={tools} />}
      <EditorContent editor={editor} />
    </div>
  );
});
export default DraftEditor;
