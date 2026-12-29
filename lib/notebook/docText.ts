import "server-only";
import { inflateRawSync } from "node:zlib";

// Pulls readable text out of an uploaded essay, so readers can read it on the page instead of downloading it.
// .docx is a zip; its text is in word/document.xml. Read with Node's own zlib, so there's no extra package.

const MAX_XML = 20 * 1024 * 1024;

// One file out of a zip, or null. Uses the central directory, so sizes are right even when the local header omits them.
function unzipOne(buf: Buffer, want: string): Buffer | null {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) return null;
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let n = 0; n < count && p + 46 <= buf.length; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) return null;
    const method = buf.readUInt16LE(p + 10);
    const compressed = buf.readUInt32LE(p + 20);
    const size = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28), extraLen = buf.readUInt16LE(p + 30), commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString("utf8");
    p += 46 + nameLen + extraLen + commentLen;
    if (name !== want) continue;
    if (size > MAX_XML || local + 30 > buf.length || buf.readUInt32LE(local) !== 0x04034b50) return null;
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(start, start + compressed);
    if (method === 0) return Buffer.from(data);
    if (method === 8) return inflateRawSync(data, { maxOutputLength: MAX_XML });
    return null;
  }
  return null;
}

const decode = (s: string) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, "&");

// The paragraphs of a .docx, in order. Tabs and line breaks inside a paragraph are kept; formatting is not.
function docxParagraphs(buf: Buffer): string[] | null {
  let xml: string;
  try {
    const doc = unzipOne(buf, "word/document.xml");
    if (!doc) return null;
    xml = doc.toString("utf8");
  } catch {
    return null;
  }
  const body = xml.replace(/<w:del\b[\s\S]*?<\/w:del>/g, ""); // tracked deletions aren't part of the text
  const out: string[] = [];
  for (const m of body.matchAll(/<w:p[ >][\s\S]*?<\/w:p>|<w:p\/>/g)) {
    let t = "";
    for (const r of m[0].matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\/>|<w:br\/>|<w:cr\/>/g)) {
      if (r[1] !== undefined) t += decode(r[1]);
      else t += r[0] === "<w:tab/>" ? "\t" : "\n";
    }
    out.push(t);
  }
  // Collapse runs of empty paragraphs (spacing in Word) to one.
  return out.map((s) => s.replace(/\s+$/, "")).filter((s, i, all) => s || (i > 0 && all[i - 1]));
}

export const ext = (name: string) => (name.includes(".") ? name.slice(name.lastIndexOf(".") + 1).toLowerCase() : "");

// Readable text for a file the student uploaded, or null when it's a kind we can't read (PDF, .doc, .pages…).
export function fileText(name: string, buf: Buffer): string | null {
  const e = ext(name);
  if (e === "txt") return buf.toString("utf8").replace(/^﻿/, "").replace(/\r\n?/g, "\n").trim();
  if (e === "docx") {
    const p = docxParagraphs(buf);
    return p ? p.join("\n\n").replace(/\n{3,}/g, "\n\n").trim() : null;
  }
  return null;
}
