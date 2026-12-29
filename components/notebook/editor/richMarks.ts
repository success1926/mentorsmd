import { Extension, Mark, mergeAttributes, type Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { TableKit } from "@tiptap/extension-table";
import { FindWords } from "./findWords";
import { cleanLink, fromClass, MAX_INDENT, type Align, type LineSpacing, type Ink, type Marker, type TextSize } from "@/lib/notebook/rich";

// The editor's side of the toolbar's formatting (lib/writing/rich): color, highlight and size as marks, alignment and
// indent on paragraphs and headings. All are class names, so what's saved is exactly what the server keeps.

const classMark = (name: string, kind: "ink" | "hl" | "size", tag: "span" | "mark") =>
  Mark.create({
    name,
    addAttributes() {
      return { value: { default: null, parseHTML: (el: HTMLElement) => fromClass(el.className, kind), renderHTML: (a: Record<string, unknown>) => (a.value ? { class: `rt-${kind}-${a.value}` } : {}) } };
    },
    parseHTML() {
      return [{ tag, getAttrs: (el) => (fromClass((el as HTMLElement).className, kind) ? null : false), consuming: false }];
    },
    renderHTML({ HTMLAttributes }) {
      return [tag, mergeAttributes(HTMLAttributes), 0];
    },
  });
const InkMark = classMark("ink", "ink", "span");
const SizeMark = classMark("textSize", "size", "span");
const MarkerMark = classMark("marker", "hl", "mark");

const BLOCKS = ["paragraph", "heading"];
const BlockLook = Extension.create({
  name: "blockLook",
  addGlobalAttributes() {
    return [
      {
        types: BLOCKS,
        attributes: {
          align: { default: null, parseHTML: (el: HTMLElement) => fromClass(el.className, "al"), renderHTML: (a: Record<string, unknown>) => (a.align ? { class: `rt-al-${a.align}` } : {}) },
          indent: { default: 0, parseHTML: (el: HTMLElement) => Number(fromClass(el.className, "in") ?? 0), renderHTML: (a: Record<string, unknown>) => (a.indent ? { class: `rt-in-${a.indent}` } : {}) },
          spacing: { default: null, parseHTML: (el: HTMLElement) => fromClass(el.className, "ls"), renderHTML: (a: Record<string, unknown>) => (a.spacing ? { class: `rt-ls-${a.spacing}` } : {}) },
        },
      },
    ];
  },
});

export const richExtensions = (levels: (1 | 2 | 3)[], openLinks: boolean) => [
  StarterKit.configure({
    heading: { levels }, code: false, codeBlock: false, ...(levels.includes(1) ? {} : { blockquote: false as const, horizontalRule: false as const }),
    link: { openOnClick: openLinks, autolink: false, linkOnPaste: true, protocols: ["http", "https", "mailto", "tel"], HTMLAttributes: { target: "_blank", rel: "noopener noreferrer nofollow" } },
  }),
  InkMark, SizeMark, MarkerMark, BlockLook, FindWords,
  // Dec 22: checklists and tables everywhere a document is written.
  TaskList, TaskItem.configure({ nested: true }), TableKit.configure({ table: { resizable: true, cellMinWidth: 60 } }),
];

// ---------------------------------------------------------------------------
// What the toolbar's buttons do
// ---------------------------------------------------------------------------

type M = "ink" | "marker" | "textSize";
export const markOf = (e: Editor, m: M) => (e.getAttributes(m).value as string | null | undefined) ?? null;
export function setMark(e: Editor, m: M, value: Ink | Marker | TextSize | null) {
  const c = e.chain().focus();
  if (value) c.setMark(m, { value }).run();
  else c.unsetMark(m).run();
}
export const alignOf = (e: Editor): Align | null => ((e.getAttributes("paragraph").align ?? e.getAttributes("heading").align) as Align | null) ?? null;
function eachBlock(e: Editor, change: (attrs: Record<string, unknown>) => Record<string, unknown>) {
  e.chain().focus().command(({ tr, state }) => {
    const { from, to } = state.selection;
    state.doc.nodesBetween(from, to, (node, pos) => {
      if (BLOCKS.includes(node.type.name)) tr.setNodeMarkup(pos, undefined, change(node.attrs));
      return true;
    });
    return true;
  }).run();
}
export const setAlign = (e: Editor, align: Align | null) => eachBlock(e, (a) => ({ ...a, align }));
export const spacingOf = (e: Editor): LineSpacing | null => ((e.getAttributes("paragraph").spacing ?? e.getAttributes("heading").spacing) as LineSpacing | null) ?? null;
export const setSpacing = (e: Editor, spacing: LineSpacing | null) => eachBlock(e, (a) => ({ ...a, spacing }));
export function indent(e: Editor, by: 1 | -1) {
  for (const item of ["taskItem", "listItem"]) {
    if (e.isActive(item)) {
      const c = e.chain().focus();
      if (by > 0) c.sinkListItem(item).run();
      else c.liftListItem(item).run();
      return;
    }
  }
  eachBlock(e, (a) => ({ ...a, indent: Math.max(0, Math.min(MAX_INDENT, Number(a.indent ?? 0) + by)) }));
}
export function clearLook(e: Editor) {
  e.chain().focus().unsetAllMarks().clearNodes().run();
  eachBlock(e, (a) => ({ ...a, align: null, indent: 0, spacing: null }));
}
// "" takes the link off. Returns false when that isn't a web address.
export function setLink(e: Editor, typed: string): boolean {
  if (!typed.trim()) {
    e.chain().focus().extendMarkRange("link").unsetLink().run();
    return true;
  }
  const href = cleanLink(typed);
  if (!href) return false;
  if (e.state.selection.empty && !e.isActive("link")) e.chain().focus().insertContent({ type: "text", text: typed.trim(), marks: [{ type: "link", attrs: { href } }] }).run();
  else e.chain().focus().extendMarkRange("link").setLink({ href }).run();
  return true;
}
