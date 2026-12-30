// Commenting on selected words: what the browser sends (components/notebook/editor/commentText.ts) has to be findable
// in the server's own text of the same writing (htmlToText, anchorOf), for every possible selection.
import { test } from "node:test";
import assert from "node:assert/strict";
import { getSchema, type JSONContent } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import { findRanges, pickWords } from "@/components/notebook/editor/commentText";
import { richExtensions } from "@/components/notebook/editor/richMarks";
import { cleanHtml } from "@/lib/notebook/clean";
import { anchorOf } from "@/lib/writing";
import { htmlToText } from "@/lib/writingRules";

const schema = getSchema(richExtensions([2, 3], false));
const t = (text: string): JSONContent => ({ type: "text", text });
const br: JSONContent = { type: "hardBreak" };
const p = (...content: JSONContent[]): JSONContent => ({ type: "paragraph", content });
const item = (...content: JSONContent[]): JSONContent => ({ type: "listItem", content });
const list = (...content: JSONContent[]): JSONContent => ({ type: "bulletList", content });
const doc = (...content: JSONContent[]) => schema.nodeFromJSON({ type: "doc", content });

// The HTML the editor saves (no browser here, so only the tags these documents use), cleaned as the server does.
const TAG: Record<string, string> = { paragraph: "p", heading: "h2", bulletList: "ul", listItem: "li" };
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\u00a0/g, "&nbsp;");
function html(node: PMNode): string {
  if (node.isText) return node.marks.some((m) => m.type.name === "bold") ? `<strong>${esc(node.text!)}</strong>` : esc(node.text!);
  if (node.type.name === "hardBreak") return "<br>";
  let inside = "";
  node.forEach((c) => { inside += html(c); });
  const tag = TAG[node.type.name];
  return tag ? `<${tag}>${inside}</${tag}>` : inside;
}
const flat = (s: string) => s.replace(/\s+/g, " ").trim();

const DOCS: Record<string, PMNode> = {
  "line breaks": doc(p(t("word1"), br, t("word2"), br, br, t("word3 end"))),
  "paragraphs, some empty": doc(p(), p(t("first one")), p(), p(), p(t("second  one ")), p(t("third"))),
  "headings and bold": doc({ type: "heading", attrs: { level: 2 }, content: [t("My Title")] }, p(t("some "), { ...t("bold"), marks: [{ type: "bold" }] }, t(" & <plain>\u00a0words"))),
  lists: doc(p(t("before")), list(item(p(t("one"), br, t("more"))), item(p(t("two")), list(item(p(t("inner")))))), p(t("after"))),
  "repeated words": doc(p(t("the cat")), p(t("the"), br, t("cat")), list(item(p(t("the cat"))), item(p(t("the cat the cat"))))),
};

for (const [name, d] of Object.entries(DOCS)) {
  test(`every selection is found where the browser says it is: ${name}`, () => {
    const saved = cleanHtml(html(d)), server = flat(htmlToText(saved));
    let tried = 0;
    for (let from = 0; from < d.content.size; from++)
      for (let to = from + 1; to <= d.content.size; to++) {
        const got = pickWords(d, from, to);
        if (!got) continue;
        tried++;
        const words = flat(got.quote);
        assert.equal(server.slice(got.anchor, got.anchor + words.length), words, `${from}-${to}`);
        assert.ok(anchorOf(saved, got.quote, got.anchor) >= 0, `${from}-${to} refused`);
        // The highlight goes on the words that were selected, not on another copy of them.
        const ranges = findRanges(d, { id: "x", ...got })!;
        assert.ok(ranges[0][0] >= from && ranges[ranges.length - 1][1] <= to, `${from}-${to} highlighted elsewhere`);
      }
    assert.ok(tried > 20);
  });
}

test("words on both sides of a line break stay apart", () => {
  const d = DOCS["line breaks"];
  assert.equal(pickWords(d, 1, 12)!.quote, "word1\nword2");
});

test("only spaces or an empty line selected: nothing to comment on", () => {
  assert.equal(pickWords(doc(p(t("a   b"))), 2, 4), null);
  assert.equal(pickWords(doc(p(), p(), p(t("a"))), 0, 4), null);
});

test("comments saved on one line, or with blank lines in them, are still highlighted", () => {
  const d = DOCS["paragraphs, some empty"];
  for (const quote of ["first one second one", "first one\n\n\nsecond  one"]) assert.ok(findRanges(d, { id: "x", quote, anchor: 0 }), quote);
});

test("repeated words: the comment stays on the copy that was picked", async () => {
  const { anchorOf } = await import("@/lib/writing");
  assert.equal(anchorOf("<p>the cat the cat</p>", "the cat", 8), 8);
  assert.equal(anchorOf("<p>the cat the cat</p>", "the cat", 0), 0);
  assert.equal(anchorOf("<ul><li>one<ul><li>two</li></ul></li></ul>", "one two", 0), 0);
  assert.equal(anchorOf("<p>gone</p>", "the cat", 3), -1);
});
