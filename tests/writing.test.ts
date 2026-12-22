// Cleaning what is pasted or typed in the Writing Room (lib/writingRules.ts), and the shared "send JSON" helper.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanHtml, htmlToText } from "@/lib/writingRules";
import { CANT_CONNECT, postJson } from "@/lib/postJson";

// Cleaning twice (the browser, then the server) must change nothing the second time.
function clean(html: string) {
  const once = cleanHtml(html);
  assert.equal(cleanHtml(once), once);
  return once;
}

test("a Google Docs paste isn't all bold, and keeps the real bold and italic", () => {
  const span = (css: string, text: string) => `<span style="font-size:11pt;font-family:Arial,sans-serif;color:#000000;${css}">${text}</span>`;
  const docs =
    `<meta charset='utf-8'><b style="font-weight:normal;" id="docs-internal-guid-1"><p dir="ltr" style="line-height:1.38">` +
    `${span("font-weight:400;font-style:normal;text-decoration:none", "I saw ")}${span("font-weight:700;font-style:normal", "two")}` +
    `${span("font-weight:400;font-style:italic", " patients")}</p><br /><p dir="ltr">${span("font-weight:400", "Then I left.")}</p></b><br class="Apple-interchange-newline">`;
  assert.equal(clean(docs), "<p>I saw <b>two</b><i> patients</i></p><p>Then I left.</p>");
  assert.equal(clean(`<b style="font-weight:normal"><p>x</p><p>y</p></b>`), "<p>x</p><p>y</p>");
});

test("bold, italic, underline and strikethrough written as styles are kept", () => {
  assert.equal(clean(`<p><span style="font-weight:bold">a</span> <span style='font-style: italic'>b</span></p>`), "<p><b>a</b> <i>b</i></p>");
  assert.equal(clean(`<p><span style="text-decoration:underline">a</span><span style="text-decoration-line:line-through">b</span></p>`), "<p><u>a</u><s>b</s></p>");
  assert.equal(clean(`<p><span style="font-weight:700;font-style:italic">a</span></p>`), "<p><b><i>a</i></b></p>");
  assert.equal(clean(`<p><b>a <span style="font-weight:400">b</span></b></p>`), "<p><b>a </b>b</p>");
});

test("list items with paragraphs inside stay one clean list", () => {
  assert.equal(clean("<ul><li><p>one</p></li><li><p>two</p></li></ul>"), "<ul><li>one</li><li>two</li></ul>");
  assert.equal(clean("<ol>\n<li><p>one</p>\n<p>more</p></li>\n</ol><p>after</p>"), "<ol><li>one<br>more</li></ol><p>after</p>");
});

test("nested lists stay nested, and what follows them is outside", () => {
  assert.equal(clean("<ul><li>a<ul><li>b</li></ul></li><li>c</li></ul><p>d</p>"), "<ul><li>a<ul><li>b</li></ul></li><li>c</li></ul><p>d</p>");
  // Google Docs puts the inner list beside the item, not in it.
  assert.equal(clean("<ul><li><p>a</p></li><ul><li><p>b</p></li></ul><li><p>c</p></li></ul>"), "<ul><li>a</li><ul><li>b</li></ul><li>c</li></ul>");
});

test("a plain Word paste keeps its words and paragraphs", () => {
  const word =
    `<html xmlns:o="urn:x"><head><style><!-- p.MsoNormal {margin:0} --></style></head><body lang=EN-US><!--StartFragment-->` +
    `<p class=MsoNormal><b><span style='font-size:12.0pt'>Title</span></b><o:p></o:p></p>\n\n<p class=MsoNormal>Body &amp; more<o:p></o:p></p><!--EndFragment--></body></html>`;
  assert.equal(clean(word), "<p><b>Title</b></p><p>Body &amp; more</p>");
});

test("what the editor writes comes back unchanged", () => {
  for (const html of ["<p>one</p><p><br></p><p>two</p>", "<p>a<br>b</p>", "<p>a <b>b</b> <i>c</i> <u>d</u> <s>e</s></p>", "<p> x</p>", "<p>a</p><ul><li>b</li></ul><p>c</p>", ""]) assert.equal(clean(html), html);
  assert.equal(clean("first<div>second</div><div><br></div>"), "<p>first</p><p>second</p><p><br></p>");
  assert.equal(clean("a<br>b<br>"), "<p>a<br>b</p>");
  assert.equal(clean("<h1>T</h1><strong>b</strong><em>i</em>"), "<p>T</p><p><b>b</b><i>i</i></p>");
});

test("nothing that can run is ever kept", () => {
  assert.equal(clean(`<p onclick="alert(1)" style="background:url(javascript:alert(1))">a</p>`), "<p>a</p>");
  assert.equal(clean(`<script>alert(1)</script><style>p{}</style><p>a</p><iframe src="x">z</iframe>`), "<p>a</p>");
  assert.equal(clean(`<b style="font-weight:700" onmouseover="x()">a</b><img src=x onerror=alert(1)><a href="javascript:x()">b</a>`), "<p><b>a</b>b</p>");
  const nasty = [
    `<scr<script>x</script>ipt>alert(1)</script>`, `<p <b onclick=x>>a`, `<<b>script>alert(1)<</b>/script>`, `<b style="font-weight:700"><script >x`, `<svg/onload=alert(1)>`,
    `<span style="font-weight:bold&quot;><img src=x onerror=alert(1)>">a</span>`, `</li></ul></p></b><li onclick=x><ul></ol>a<p>b`, `<br onclick=x/><li><p><ul><b>a`,
  ];
  for (const html of nasty) {
    const out = clean(html);
    assert.equal(out.replace(/<\/?(?:p|b|i|u|s|ul|ol|li)>|<br>/g, "").search(/[<>]/), -1, out); // only plain tags, with no attributes
    for (const t of ["p", "b", "i", "u", "s", "ul", "ol", "li"]) assert.equal(out.split(`<${t}>`).length, out.split(`</${t}>`).length, out);
  }
});

test("no words are lost", () => {
  assert.equal(htmlToText(cleanHtml("<table><tr><td>a</td></tr></table><ul>loose<li>b</li></ul><li>c</li>")).replace(/\s+/g, " "), "a loose b c");
});

test("postJson passes on the server's own error and never throws", async () => {
  const g = globalThis as any;
  const realFetch = g.fetch;
  try {
    g.fetch = async () => new Response(JSON.stringify({ error: "That time was just taken." }), { status: 409 });
    assert.deepEqual(await postJson("/x", { a: 1 }), { ok: false, status: 409, data: { error: "That time was just taken." } });
    g.fetch = async () => new Response("<html>", { status: 502 });
    assert.deepEqual(await postJson("/x"), { ok: false, status: 502, data: {} });
    g.fetch = async () => { throw new TypeError("Failed to fetch"); };
    assert.deepEqual(await postJson("/x"), { ok: false, status: 0, data: { error: CANT_CONNECT } });
  } finally {
    g.fetch = realFetch;
  }
});
