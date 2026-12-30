// The word check on shared Notebook files both people write in (sheets and
// "Notes With <mentor>"). A save is never refused over wording: after it,
// only what was newly added is checked, and flagged like a message would be
// (Admin -> Flags). Private files and the student's own writing aren't checked.
import { prisma } from "@/lib/prisma";
import { type FlagKind, type Severity, checkText } from "@/lib/moderation";
import { isShortener, outsideLinks, unsafeLinks } from "@/lib/links";
import { createFlagsForFindings } from "@/lib/flags";
import { htmlToParagraphs, notesWith } from "@/lib/writingRules";
import { type SheetData, tabsOf } from "@/lib/notebook/sheet";

export type FileWords = { html?: string | null; sheet?: SheetData | null };
type Found = { kind: FlagKind; severity: Severity; reason: string; matches: string[] };

// A file in pieces: its paragraphs, or a sheet's cells and tab names, and where its links go.
function pieces(w: FileWords): string[] {
  if (w.sheet) {
    return tabsOf(w.sheet)
      .flatMap(({ name, grid }) => [name, ...grid.cols, ...grid.rows.flat(), ...Object.values(grid.fmt?.c ?? {}).map((f) => f.ln ?? "")])
      .map((t) => String(t ?? "").trim())
      .filter(Boolean);
  }
  const html = w.html || "";
  return [...htmlToParagraphs(html), ...[...html.matchAll(/href="([^"]*)"/gi)].map((m) => m[1]!.replace(/&amp;/g, "&"))].filter(Boolean);
}

const minus = (a: string[], b: string[]) => { const had = new Set(b); return [...new Set(a)].filter((x) => !had.has(x)); };

// The paragraphs or cells that weren't there before. Cells keep a mark
// between them, so three numbers side by side don't read as a phone number.
export function addedText(before: FileWords, after: FileWords): string {
  return minus(pieces(after), pieces(before)).join(after.sheet ? " | " : "\n\n");
}

const LINK_REASON = "Shortened link (it hides where it goes)";
function wordsFound(text: string): Found[] {
  const check = checkText(text);
  const short = outsideLinks(text).filter(isShortener);
  return [
    // A message with these is refused. Here it's already saved, so the team hears about it.
    ...(check.blocked ? [{ kind: "LANGUAGE" as const, severity: (check.blocked.reason === "Slur" ? 2 : 3) as Severity, reason: check.blocked.reason, matches: check.blocked.matches }] : []),
    ...check.findings,
    ...(short.length ? [{ kind: "LINK" as const, severity: 2 as const, reason: LINK_REASON, matches: short }] : []),
  ];
}

// What the check finds in the newly added words. An edited paragraph counts
// as new, so anything its old wording already had is left out.
export function addedFindings(before: FileWords, after: FileWords): { text: string; findings: Found[] } {
  const text = addedText(before, after);
  const found = text ? wordsFound(text) : [];
  if (!found.length) return { text, findings: [] };
  const old = new Set(wordsFound(addedText(after, before)).flatMap((f) => f.matches));
  return { text, findings: found.map((f) => ({ ...f, matches: f.matches.filter((m) => !old.has(m)) })).filter((f) => f.matches.length) };
}

// The files both people write in.
export const bothWrite = (doc: { type: string; planKey: string | null; planMentorId: string | null }) => doc.type === "SHEET" || !!notesWith(doc);

// Run after a save (runAfterResponse). mentorIds: who can open the file now;
// nobody means it's private. One flag a day per person, file and kind of
// problem, so saving again while typing doesn't raise the same one again.
export async function flagAdded(doc: { id: string; title: string; type: string; planKey: string | null; planMentorId: string | null; studentId: string }, byId: string, mentorIds: string[], before: FileWords, after: FileWords) {
  if (!mentorIds.length || !bothWrite(doc)) return;
  const { text, findings } = addedFindings(before, after);
  const unsafe = await unsafeLinks(outsideLinks(text));
  if (unsafe.length) findings.push({ kind: "LINK", severity: 3, reason: "Dangerous link (Google Safe Browsing)", matches: unsafe });
  if (!findings.length) return;
  // Their conversation, so the team can open it (and a student under 18 counts as one).
  const sellerId = byId === doc.studentId ? mentorIds[0]! : byId;
  const conversation = await prisma.conversation.findFirst({ where: { buyerId: doc.studentId, sellerId }, select: { id: true } });
  await createFlagsForFindings(findings, {
    details: `Written in the shared Notebook file "${doc.title}"`,
    // The part around the first match: a long paste would be cut off before it.
    evidence: around(text, findings[0]!.matches[0]!),
    subjectUserId: byId,
    conversationId: conversation?.id ?? null,
    dedupeKey: `notebook:${doc.id}:${byId}`,
    dedupeDays: 1,
  });
}

function around(text: string, match: string) {
  const at = Math.max(0, text.toLowerCase().indexOf(match.toLowerCase()));
  return text.slice(Math.max(0, at - 1000), at + 3000);
}
