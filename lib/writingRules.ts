// Writing Room (Nov 2026): pure rules shared by the website, the server and
// the phone app's API. No database here, safe to import in the browser.
// The server side (who can see what, saving, emails) is lib/writing.ts.

export const WRITING_KINDS = [
  { key: "PERSONAL_STATEMENT", label: "Personal Statement", folder: "PRIMARY", limit: 5300, unit: "CHARS" },
  { key: "ACTIVITY", label: "Work and Activities Entry", folder: "PRIMARY", limit: 700, unit: "CHARS" },
  { key: "SECONDARY", label: "Secondary Essay", folder: "SECONDARIES", limit: null, unit: "WORDS" },
  { key: "INTERVIEW", label: "Interview Practice", folder: "INTERVIEWS", limit: null, unit: null },
  { key: "NOTES", label: "Notes", folder: "NOTES", limit: null, unit: null },
  { key: "OTHER", label: "Other Writing", folder: "OTHER", limit: null, unit: null },
] as const;
export type WritingKind = (typeof WRITING_KINDS)[number]["key"];

export const WRITING_FOLDERS = [
  { key: "PRIMARY", label: "Primary Application" },
  { key: "SECONDARIES", label: "Secondaries" },
  { key: "INTERVIEWS", label: "Interviews" },
  { key: "NOTES", label: "My Notes" },
  { key: "OTHER", label: "Other" },
] as const;
export type WritingFolder = (typeof WRITING_FOLDERS)[number]["key"];

export const kindLabel = (k: string) => WRITING_KINDS.find((x) => x.key === k)?.label || "Writing";
export const folderLabel = (k: string) => WRITING_FOLDERS.find((x) => x.key === k)?.label || "Other";
export const isKind = (k: unknown): k is WritingKind => WRITING_KINDS.some((x) => x.key === k);
export const isFolder = (k: unknown): k is WritingFolder => WRITING_FOLDERS.some((x) => x.key === k);

// Status of a document, from the student's side and the mentor's side.
// "Only Me" isn't stored: a document nobody is shared with is private
// (hidden from mentors and from a parent).
export const WRITING_STATUS = ["DRAFTING", "ASKED", "BACK", "FINAL"] as const;
export type WritingStatus = (typeof WRITING_STATUS)[number];
export function statusLabel(status: string, opts: { shared: boolean; audience?: "student" | "mentor" | "admin" }) {
  if (status === "FINAL") return { text: "Final", tone: "success" };
  if (opts.audience === "mentor") {
    if (status === "ASKED") return { text: "Asked You to Review", tone: "warning" };
    if (status === "BACK") return { text: "Sent Back", tone: "blue" };
    return { text: "Drafting", tone: "brand" };
  }
  if (!opts.shared) return { text: "Only Me", tone: "" };
  if (status === "ASKED") return { text: "Waiting on Mentor", tone: "warning" };
  if (status === "BACK") return { text: "Mentor Replied", tone: "blue" };
  return { text: "Drafting", tone: "brand" };
}

// How long a review should take (the student's estimate) and the time a
// mentor can log from a document: written work is logged in 30- or
// 60-minute blocks (lib/hours.ts isBlockMinutes).
export const ESTIMATE_OPTIONS = [30, 60, 90, 120];
export const LOG_OPTIONS = [30, 60] as const;

// After a student's last package with a mentor ends, that mentor can still
// read (not comment on) what was shared for this many days.
export const READ_ONLY_DAYS = 14;

export const LIMITS = {
  title: 120,
  school: 80,
  html: 200_000,
  quote: 1000,
  comment: 4000,
  note: 1000,
  draftName: 40,
  draftsPerDoc: 20,
  docsPerStudent: 300,
};

// Plain text of a draft (what counts toward the limit and where comments
// point). Paragraph breaks become blank lines.
export function htmlToText(html: string) {
  return html
    .replace(/<\/(p|li)>/gi, "\n\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function htmlToParagraphs(html: string) {
  return htmlToText(html)
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
}

export function countOf(text: string, unit: string | null | undefined) {
  if (unit === "WORDS") return text.trim() ? text.trim().split(/\s+/).length : 0;
  return text.length;
}

export function unitLabel(unit: string | null | undefined, n = 2) {
  if (unit === "WORDS") return n === 1 ? "word" : "words";
  return n === 1 ? "character" : "characters";
}

export function minutesLabel(m: number) {
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (!h) return `${r} min`;
  return `${h} hr${r ? ` ${r} min` : ""}`;
}

// Event wording for History (admin) and the "Recent" list.
export const EVENT_LABEL: Record<string, string> = {
  CREATED: "created the document",
  RENAMED: "changed the details",
  SHARED: "shared it with",
  UNSHARED: "stopped sharing it with",
  DRAFT_ADDED: "added a draft",
  MAIN_DRAFT: "picked the main draft",
  COMMENTED: "commented",
  REPLIED: "replied to a comment",
  RESOLVED: "resolved a comment",
  REOPENED: "reopened a comment",
  ASKED: "asked for a review from",
  REMINDED: "sent a reminder to",
  SENT_BACK: "logged time and sent it back",
  FINAL: "marked it final",
  REOPENED_DOC: "reopened it for editing",
  DELETED: "deleted it",
};

// ---- Cleaning what the editor sends ----
// Only these tags, with no attributes at all, are ever stored. Everything
// else is dropped (its text kept); script/style blocks are dropped whole.
const ALLOWED = new Set(["p", "br", "b", "strong", "i", "em", "u", "s", "strike", "ul", "ol", "li"]);
const RENAME: Record<string, string> = { strong: "b", em: "i", strike: "s", div: "p", h1: "p", h2: "p", h3: "p", h4: "p", blockquote: "p" };

const INLINE = new Set(["b", "i", "u", "s", "span"]);

// What an inline tag switches on or off. Google Docs writes bold and italic as styles on a <span>, and wraps
// everything it copies in <b style="font-weight:normal">. The style is only read here, never kept.
function inlineStyle(name: string, tag: string) {
  const css = (/\sstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag)?.slice(1).find(Boolean) || "").toLowerCase();
  const value = (prop: string) => new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]*)`).exec(css)?.[1].trim() || "";
  const on = new Set<string>(name === "span" ? [] : [name]);
  const off = new Set<string>();
  const set = (t: string, yes: boolean) => { (yes ? on : off).add(t); (yes ? off : on).delete(t); };
  const weight = value("font-weight");
  if (weight) set("b", /^bold/.test(weight) || Number.parseInt(weight, 10) >= 600);
  const slant = value("font-style");
  if (slant) set("i", /^(italic|oblique)/.test(slant));
  const line = `${value("text-decoration")} ${value("text-decoration-line")}`;
  if (line.includes("underline")) on.add("u");
  if (line.includes("line-through")) on.add("s");
  return { name, on, off };
}

// The result is always well formed: a row of <p>, <ul> and <ol>, with no <p> inside a list item (two paragraphs
// in one item become a line break) and bold/italic closed at the end of each paragraph.
export function cleanHtml(input: string) {
  const s = String(input || "").replace(/<(script|style|template|iframe|object)[\s\S]*?<\/\1\s*>/gi, "").replace(/<!--[\s\S]*?-->/g, "");
  const out: string[] = [];
  const inline: ReturnType<typeof inlineStyle>[] = []; // inline tags open in the input
  const lists: { tag: string; li: boolean; filled: boolean; newLine: boolean }[] = []; // lists open in the output
  let have: string[] = []; // b/i/u/s open in the output
  let open = false; // a <p> is open in the output
  let inP = 0; // paragraph tags open in the input
  let space = ""; // spaces at the start of a paragraph, kept once it has words
  let breaks = 0; // line breaks in loose text, kept only when more text follows

  function formatTo(want: string[]) {
    let same = 0;
    while (same < have.length && have[same] === want[same]) same++;
    for (const t of have.slice(same).reverse()) out.push(`</${t}>`);
    for (const t of want.slice(same)) out.push(`<${t}>`);
    have = want;
  }
  function wanted() {
    const on = new Set<string>();
    for (const x of inline) { x.off.forEach((t) => on.delete(t)); x.on.forEach((t) => on.add(t)); }
    return [...on];
  }
  function endParagraph() {
    formatTo([]);
    if (open) out.push("</p>");
    open = false;
    space = "";
    breaks = 0;
  }
  function endItem() {
    formatTo([]);
    const list = lists[lists.length - 1];
    if (list?.li) out.push("</li>");
    if (list) list.li = false;
  }
  function endList() {
    endItem();
    const list = lists.pop();
    if (list) out.push(`</${list.tag}>`);
  }
  function startItem() {
    endItem();
    out.push("<li>");
    Object.assign(lists[lists.length - 1], { li: true, filled: false, newLine: false });
  }
  // Words or a line break: opens whatever paragraph or list item they need.
  function add(content: string) {
    const list = lists[lists.length - 1];
    if (list) {
      if (!list.li) startItem();
      if (list.newLine && list.filled) { formatTo([]); out.push("<br>"); }
      list.newLine = false;
      list.filled = true;
    } else {
      if (!open) out.push("<p>", space);
      open = true;
      space = "";
      for (; breaks; breaks--) out.push("<br>");
    }
    formatTo(wanted());
    out.push(content);
  }

  for (const part of s.split(/(<[^<>]*>)/)) {
    if (!(part.startsWith("<") && part.endsWith(">"))) {
      // Text: keep entities, but never a raw < or >.
      const text = part.replace(/</g, "&lt;").replace(/>/g, "&gt;");
      const list = lists[lists.length - 1];
      if (text.trim()) add(text);
      else if (list ? list.li && list.filled && !list.newLine : open && !breaks) { if (text) add(text); }
      else if (!list && inP) space += text;
      continue;
    }
    const tag = /^<\s*(\/)?\s*([a-zA-Z0-9]+)[^>]*?(\/)?\s*>$/.exec(part);
    if (!tag) continue;
    const closing = !!tag[1];
    let name = tag[2].toLowerCase();
    name = RENAME[name] || name;
    if (INLINE.has(name)) {
      if (!closing) { inline.push(inlineStyle(name, part)); continue; }
      const at = inline.map((x) => x.name).lastIndexOf(name);
      if (at >= 0) inline.splice(at, 1);
      continue;
    }
    if (!ALLOWED.has(name)) continue;
    if (name === "li" && !lists.length) name = "p"; // an item copied without its list
    if (name === "br") {
      if (lists.length || inP) add("<br>");
      else if (open) breaks++;
    } else if (name === "p") {
      inP = Math.max(0, inP + (closing ? -1 : 1));
      if (lists.length) lists[lists.length - 1].newLine = true;
      else endParagraph();
    } else if (name === "li") {
      if (closing) endItem();
      else startItem();
    } else if (closing) {
      if (lists.length) endList();
    } else {
      if (lists.length) formatTo([]);
      else endParagraph();
      out.push(`<${name}>`);
      lists.push({ tag: name, li: false, filled: false, newLine: false });
    }
  }
  while (lists.length) endList();
  endParagraph();
  return out.join("");
}

// Text the student pastes or types without paragraphs becomes paragraphs.
export function textToHtml(text: string) {
  return String(text || "")
    .split(/\n{2,}|\r\n\r\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${p.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\n/g, "<br>")}</p>`)
    .join("");
}

