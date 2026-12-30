// The Notebook (the Writing Room until Dec 2026): pure rules shared by the
// website, the server and the phone app's API. No database here, safe to
// import in the browser. The server side (who can see what, saving, emails)
// is lib/writing.ts; what a package fills in is lib/notebook/plan.ts.

// ESSAY and DOC: the student's own writing; mentors comment, never edit
// (documents since Dec 29 2026). SHEET: mentors it's shared with edit it too.
// The one document a mentor also writes in is "Notes With <mentor>".
export const FILE_TYPES = [
  { key: "DOC", label: "Document" },
  { key: "SHEET", label: "Sheet" },
  { key: "ESSAY", label: "Essay" },
] as const;
export type FileType = (typeof FILE_TYPES)[number]["key"];
export const isFileType = (t: unknown): t is FileType => FILE_TYPES.some((x) => x.key === t);
// "Notes With <mentor>", made when they booked: whose notes they are, or null.
export const notesWith = (f: { type: string; planKey: string | null; planMentorId: string | null }) => (f.type === "DOC" && f.planKey === "NOTES" ? f.planMentorId : null);
// Whether a mentor it's shared with may change what's in a file.
export const mentorCanEdit = (f: { type: string; planKey: string | null; planMentorId: string | null }, mentorId: string) => f.type === "SHEET" || notesWith(f) === mentorId;
export const typeLabel = (t: string) => FILE_TYPES.find((x) => x.key === t)?.label || "Essay";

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

export const LIMITS = {
  title: 120,
  school: 80,
  html: 400_000,
  folderName: 60,
  folders: 100,
  folderDepth: 5,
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
    .replace(/<\/(p|li|h2|h3)>/gi, "\n\n")
    .replace(/<br\s*\/?>|<[uo]l[^>]*>/gi, "\n") // a list inside a list item starts a new line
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
  RESTORED: "put it back",
  MOVED: "moved it to",
  COPIED: "made a copy of",
  EDITED: "edited it",
  OLD_VERSION: "went back to an earlier version",
  FROM_PLAN: "was added from the package",
  LOGGED: "logged time",
};

// Text the student pastes or types without paragraphs becomes paragraphs.
export function textToHtml(text: string) {
  return String(text || "")
    .split(/\n{2,}|\r\n\r\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${p.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\n/g, "<br>")}</p>`)
    .join("");
}

