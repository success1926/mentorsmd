// The Notebook, server side (the Writing Room until Dec 2026; the tables
// keep their Writing names). One notebook per student: folders, documents,
// sheets and essays, all private until the student shares a file with a
// mentor they have an active package with. Mentors log their time from a
// file; it comes out of the student's hours like any written work
// (lib/hourLog.ts).
//
// Who sees what:
//  - student: all their own files, every draft, every comment.
//  - mentor: files shared with them, only while the student has an active
//    package with them. They only comment on essays (main draft) and
//    documents, and edit shared sheets and their own "Notes With" document
//    (lib/writingRules.ts mentorCanEdit). They see only the comments between
//    them and the student (other mentors' advice stays private). Nothing
//    opens while a student under 18 is paused (no parent's consent).
//  - admin (permission "writing"): everything, read-only, plus History.
//  - parent (no account, a private link): files shared with a mentor, never
//    "Only Me" ones, read-only, while the student has the switch on.
// Pure rules (types, limits, counts) are in lib/writingRules.ts; what a
// package adds to the Notebook is lib/notebookPlan.ts.
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { MINOR_PAUSED, STUDENT_PAUSED } from "@/lib/gate";
import { blockBetween } from "@/lib/blocks";
import { hoursSummary } from "@/lib/hours";
import { htmlToParagraphs, htmlToText, mentorCanEdit, notesWith } from "@/lib/writingRules";
import { type SheetData, sameSheet, shownAll } from "@/lib/notebook/sheet";
import type { Prisma } from "@prisma/client";

export type WritingViewer = "student" | "mentor" | "admin" | "parent";
export type MentorAccess = "comment" | null;

export class WritingError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

export { textToHtml } from "@/lib/writingRules";
export { cleanHtml } from "@/lib/notebook/clean";

// ---- Which mentors a student can share with ----
// Every mentor with an active hours package. When the last one ends, the
// mentor's access ends with it. Blocked pairs get nothing.
export async function mentorAccessForStudent(studentId: string) {
  const orders = await prisma.order.findMany({
    where: { buyerId: studentId, kind: { not: null }, status: "IN_ESCROW" },
    select: { sellerId: true },
  });
  const map = new Map<string, MentorAccess>(orders.map((o) => [o.sellerId, "comment"]));
  if (map.size) {
    const blocks = await prisma.block.findMany({
      where: { OR: [{ blockerId: studentId, blockedId: { in: [...map.keys()] } }, { blockedId: studentId, blockerId: { in: [...map.keys()] } }] },
      select: { blockerId: true, blockedId: true },
    });
    for (const b of blocks) map.delete(b.blockerId === studentId ? b.blockedId : b.blockerId);
  }
  return map;
}

export async function mentorAccess(mentorId: string, studentId: string): Promise<MentorAccess> {
  const map = await mentorAccessForStudent(studentId);
  return map.get(mentorId) ?? null;
}

// The active hours package between them that time is logged on: the newest
// one with at least minMinutes left, or simply the newest if none has.
export async function activeOrderBetween(studentId: string, mentorId: string, minMinutes = 0) {
  const orders = await prisma.order.findMany({
    where: { buyerId: studentId, sellerId: mentorId, kind: { not: null }, status: "IN_ESCROW", disputed: false, markedCompleteAt: null },
    orderBy: { createdAt: "desc" },
    select: {
      id: true, conversationId: true, packageTitle: true, minutesPurchased: true, gig: { select: { title: true } },
      hourEntries: { select: { type: true, minutes: true, voidedAt: true, callBookingId: true } },
      callBookings: { select: { id: true, startTime: true, endTime: true, status: true, outcome: true, kind: true } },
    },
  });
  return orders.find((o) => hoursSummary(o).left >= minMinutes) ?? orders[0] ?? null;
}

// ---- Loading a document for someone ----
export type DocAccess = {
  doc: NonNullable<Awaited<ReturnType<typeof loadDocRow>>>;
  viewer: WritingViewer;
  canEdit: boolean; // the words: the student (unless it's final), or a mentor on a sheet or their shared notes
  canComment: boolean; // the student, or a mentor it's shared with (not on sheets)
  canReply: boolean;
  mentorAccess: MentorAccess;
};

async function loadDocRow(id: string) {
  return prisma.writingDoc.findFirst({
    where: { id, deletedAt: null },
    include: {
      notebookFolder: { select: { id: true, name: true } },
      student: { select: { id: true, name: true, photoUrl: true, minorStatus: true, writingParentView: true, deletedAt: true } },
      shares: { include: { mentor: { select: { id: true, name: true, photoUrl: true } } }, orderBy: { createdAt: "asc" } },
    },
  });
}

// A student under 18 whose parent or guardian hasn't consented, or withdrew.
export const studentPaused = (minorStatus: string | null | undefined) => !!minorStatus && minorStatus !== "CONSENTED";

export async function docForUser(id: string, user: { id: string; role: string }, adminCanRead = false): Promise<DocAccess | null> {
  const doc = await loadDocRow(id);
  if (!doc) return null;
  if (doc.studentId === user.id) {
    return { doc, viewer: "student", canEdit: doc.status !== "FINAL", canComment: doc.type !== "SHEET", canReply: true, mentorAccess: null };
  }
  if (user.role === "SELLER" && doc.shares.some((s) => s.mentorId === user.id)) {
    const access = await mentorAccess(user.id, doc.studentId);
    if (!access || studentPaused(doc.student.minorStatus)) return null;
    return { doc, viewer: "mentor", canEdit: mentorCanEdit(doc, user.id), canComment: doc.type !== "SHEET", canReply: true, mentorAccess: access };
  }
  if (user.role === "ADMIN" && adminCanRead) {
    return { doc, viewer: "admin", canEdit: false, canComment: false, canReply: false, mentorAccess: null };
  }
  return null;
}

// The answer when docForUser gives nothing: a mentor whose student is paused
// is told so, anyone else gets "not found".
export async function noFile(id: string, user: { id: string; role: string }, error = "File not found") {
  const doc = user.role === "SELLER" ? await loadDocRow(id) : null;
  const paused = doc && studentPaused(doc.student.minorStatus) && doc.shares.some((s) => s.mentorId === user.id) && (await mentorAccess(user.id, doc.studentId));
  return paused ? NextResponse.json({ error: MINOR_PAUSED }, { status: 403 }) : NextResponse.json({ error }, { status: 404 });
}

// The mentors who can open this file right now (none: it's private).
export async function sharedNow(doc: { studentId: string; shares: { mentorId: string }[] }) {
  if (!doc.shares.length) return [];
  const access = await mentorAccessForStudent(doc.studentId);
  return doc.shares.map((s) => s.mentorId).filter((id) => access.get(id));
}

// Why someone can't save into a shared file right now, or null: a safety
// hold on them, or the student is paused. The page shows it and keeps what
// was typed; the student can stop sharing the file and carry on.
export async function saveBlock(a: DocAccess, userId: string, mentorIds: string[]): Promise<string | null> {
  if (!mentorIds.length) return null;
  const own = a.viewer === "student" ? " Stop sharing it to keep working on it yourself." : "";
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { safetyHoldAt: true } });
  if (u?.safetyHoldAt) return `Not saved: your account is paused while our team reviews it, so you can't change a shared file right now.${own}`;
  if (studentPaused(a.doc.student.minorStatus)) return `Not saved: this file is shared, and your account is paused until your parent or guardian gives consent.${own}`;
  return null;
}

// Why a student can't share files with a mentor right now, or null. (They can
// always stop sharing.)
export async function shareBlock(userId: string): Promise<string | null> {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { minorStatus: true, safetyHoldAt: true } });
  if (studentPaused(u?.minorStatus)) return STUDENT_PAUSED;
  return u?.safetyHoldAt ? "Your account is paused while our team reviews it, so you can't share files right now. Contact us if you have questions." : null;
}

// What a parent may see: the student's switch is on (and, for a student
// under 18, consent is in place), and the file is shared with a mentor.
export function parentCanSee(doc: { shares: unknown[]; student: { writingParentView: boolean; minorStatus: string | null } }) {
  return doc.student.writingParentView && (!doc.student.minorStatus || doc.student.minorStatus === "CONSENTED") && doc.shares.length > 0;
}
// An adult student's private link for their parent (/parent/notebook/<token>).
// Minors' parents use their own page, /parent/<token>/writing.
export async function studentByParentToken(token: string) {
  if (!/^[a-f0-9]{48}$/.test(token)) return null;
  return prisma.user.findFirst({ where: { writingParentToken: token, writingParentView: true, minorStatus: null, role: "BUYER", deletedAt: null }, select: { id: true, name: true } });
}
// The shared files a parent sees, newest first.
export async function parentFiles(studentId: string) {
  const docs = await prisma.writingDoc.findMany({
    where: { studentId, deletedAt: null, shares: { some: {} } },
    orderBy: { updatedAt: "desc" },
    include: { ...summaryInclude, notebookFolder: { select: { name: true } }, drafts: { where: { isMain: true }, take: 1, select: { html: true } } },
  });
  return docs.map((d) => ({ id: d.id, title: d.title, type: d.type, folder: d.notebookFolder?.name || null, updatedAt: d.updatedAt, mentors: d.shares.map((x) => x.mentor.name), openComments: d.threads.filter((t) => !t.resolvedAt).length, text: htmlToText(d.drafts[0]?.html || ""), limitCount: d.limitCount, limitUnit: d.limitUnit }));
}

// ---- History ----
export async function logEvent(docId: string, actorId: string | null, action: string, detail?: string | null) {
  await prisma.writingEvent.create({ data: { docId, actorId, action, detail: detail ? detail.slice(0, 300) : null } });
}

// ---- What the pages and the phone app get ----
export async function docPayload(a: DocAccess, meId: string | null) {
  const { doc, viewer } = a;
  const [drafts, threadsRaw, openRequests, events, hours] = await Promise.all([
    prisma.writingDraft.findMany({
      where: { docId: doc.id, ...(viewer === "student" || viewer === "admin" ? {} : { isMain: true }) },
      orderBy: { createdAt: "asc" },
    }),
    prisma.writingThread.findMany({
      where: { docId: doc.id, ...(viewer === "mentor" ? { OR: [{ authorId: meId || "-" }, { mentorId: meId || "-" }] } : {}) },
      orderBy: { createdAt: "asc" },
      include: {
        author: { select: { id: true, name: true, role: true } },
        resolvedBy: { select: { id: true, name: true } },
        replies: { orderBy: { createdAt: "asc" }, include: { author: { select: { id: true, name: true, role: true } } } },
      },
    }),
    prisma.writingRequest.findMany({
      where: { docId: doc.id, closedAt: null, ...(viewer === "mentor" ? { mentorId: meId || "-" } : {}) },
      include: { mentor: { select: { id: true, name: true } } },
      orderBy: { createdAt: "asc" },
    }),
    viewer === "admin" || viewer === "student"
      ? prisma.writingEvent.findMany({
          where: { docId: doc.id },
          orderBy: { createdAt: "desc" },
          take: viewer === "admin" ? 300 : 20,
          include: { actor: { select: { id: true, name: true, role: true } } },
        })
      : Promise.resolve([] as never[]),
    prisma.hourEntry.findMany({
      where: { writingDocId: doc.id, voidedAt: null, ...(viewer === "mentor" ? { loggedById: meId || "-" } : {}) },
      orderBy: { createdAt: "desc" },
      select: { id: true, minutes: true, createdAt: true, note: true, orderId: true, loggedBy: { select: { id: true, name: true } } },
    }),
  ]);
  const editor = doc.editedById ? await prisma.user.findUnique({ where: { id: doc.editedById }, select: { id: true, name: true } }) : null;
  const mentorIds = doc.shares.map((s) => s.mentorId);
  const nameOf = new Map(doc.shares.map((s) => [s.mentorId, s.mentor.name]));
  // Colour per mentor, so the student can tell two mentors' comments apart.
  const tone = (authorId: string) => Math.max(0, mentorIds.indexOf(authorId)) % 4;
  const shares = viewer === "mentor" ? doc.shares.filter((s) => s.mentorId === meId) : doc.shares;
  return {
    doc: {
      id: doc.id,
      title: doc.title,
      type: doc.type,
      notesWith: notesWith(doc),
      kind: doc.kind,
      folder: doc.folder,
      folderId: viewer === "mentor" ? null : doc.notebookFolder?.id ?? null,
      folderName: viewer === "mentor" ? null : doc.notebookFolder?.name ?? null,
      editedBy: editor ? { id: editor.id, name: editor.name } : null,
      school: doc.school,
      limitCount: doc.limitCount,
      limitUnit: doc.limitUnit,
      status: doc.status,
      updatedAt: doc.updatedAt,
      student: { id: doc.student.id, name: doc.student.name },
      shares: shares.map((s) => ({ mentorId: s.mentorId, name: s.mentor.name, photoUrl: s.mentor.photoUrl, tone: tone(s.mentorId) })),
    },
    viewer,
    canEdit: a.canEdit,
    canComment: a.canComment,
    canReply: a.canReply,
    mentorAccess: a.mentorAccess,
    drafts: drafts.map((d) => ({ id: d.id, name: d.name, isMain: d.isMain, html: d.html, sheet: (d.sheet as SheetData | null) ?? null, version: d.version, paragraphs: d.sheet ? shownAll(d.sheet as SheetData).filter((r) => r.some(Boolean)).map((r) => r.filter(Boolean).join(" · ")) : htmlToParagraphs(d.html), updatedAt: d.updatedAt })),
    threads: threadsRaw.map((t) => ({
      id: t.id,
      quote: t.quote,
      anchor: t.anchor,
      createdAt: t.createdAt,
      resolvedAt: t.resolvedAt,
      resolvedBy: t.resolvedBy ? { id: t.resolvedBy.id, name: t.resolvedBy.name } : null,
      author: { id: t.author.id, name: t.author.name },
      // The mentor this comment is between ("" when it's only the student's).
      mentor: t.mentorId ? { id: t.mentorId, name: nameOf.get(t.mentorId) || (t.author.id === t.mentorId ? t.author.name : "") } : null,
      tone: tone(t.mentorId || t.author.id),
      replies: t.replies.map((r) => ({ id: r.id, body: r.body, createdAt: r.createdAt, author: { id: r.author.id, name: r.author.name, isStudent: r.author.id === doc.studentId } })),
    })),
    requests: openRequests.map((r) => ({ id: r.id, mentorId: r.mentorId, mentorName: r.mentor.name, estMinutes: r.estMinutes, note: r.note, createdAt: r.createdAt, remindedAt: r.remindedAt })),
    hours: hours.map((h) => ({ id: h.id, minutes: h.minutes, createdAt: h.createdAt, note: h.note, orderId: h.orderId, mentorName: h.loggedBy?.name || "Mentor" })),
    events: events.map((e) => ({ id: e.id, createdAt: e.createdAt, action: e.action, detail: e.detail, actor: e.actor ? { name: e.actor.name, role: e.actor.role } : null })),
  };
}

// One line per document for the lists.
export function docSummary(
  d: {
    id: string; title: string; type: string; planKey: string | null; planMentorId: string | null; folderId?: string | null; editedById?: string | null; kind: string; folder: string; school: string | null; status: string; updatedAt: Date;
    limitCount: number | null; limitUnit: string | null;
    shares: { mentorId: string; mentor: { name: string; photoUrl?: string | null } }[];
    threads?: { resolvedAt: Date | null; authorId: string; mentorId: string | null }[];
    hourEntries?: { minutes: number; loggedById: string | null }[];
    requests?: { mentorId: string; estMinutes: number; note: string | null; createdAt: Date; closedAt: Date | null }[];
    student?: { id: string; name: string };
  },
  forMentorId?: string
) {
  const threads = (d.threads || []).filter((t) => !forMentorId || t.authorId === forMentorId || t.mentorId === forMentorId);
  const req = (d.requests || []).find((r) => !r.closedAt && (!forMentorId || r.mentorId === forMentorId));
  return {
    id: d.id,
    title: d.title,
    type: d.type,
    notesWith: notesWith(d),
    folderId: forMentorId ? null : d.folderId ?? null,
    editedById: d.editedById ?? null,
    minutesLogged: (d.hourEntries || []).filter((h) => !forMentorId || h.loggedById === forMentorId).reduce((n, h) => n + h.minutes, 0),
    kind: d.kind,
    folder: d.folder,
    school: d.school,
    status: d.status,
    updatedAt: d.updatedAt,
    limitCount: d.limitCount,
    limitUnit: d.limitUnit,
    shares: (forMentorId ? d.shares.filter((s) => s.mentorId === forMentorId) : d.shares).map((s) => ({ mentorId: s.mentorId, name: s.mentor.name, photoUrl: s.mentor.photoUrl || null })),
    shared: d.shares.length > 0,
    openComments: threads.filter((t) => !t.resolvedAt).length,
    request: req ? { mentorId: req.mentorId, estMinutes: req.estMinutes, note: req.note, createdAt: req.createdAt } : null,
    student: d.student ? { id: d.student.id, name: d.student.name } : undefined,
  };
}

export const summaryInclude = {
  shares: { include: { mentor: { select: { name: true, photoUrl: true } } } },
  threads: { select: { resolvedAt: true, authorId: true, mentorId: true } },
  hourEntries: { where: { voidedAt: null }, select: { minutes: true, loggedById: true } },
  requests: { where: { closedAt: null }, select: { mentorId: true, estMinutes: true, note: true, createdAt: true, closedAt: true } },
} as const;

// Where the highlighted words sit in the main draft's text (for ordering
// comments and finding the right copy when the words appear twice).
export function anchorOf(html: string, quote: string, hint?: number) {
  const text = htmlToText(html).replace(/\s+/g, " ");
  const q = quote.replace(/\s+/g, " ").trim();
  if (!q) return -1;
  if (typeof hint === "number" && hint >= 0) {
    // The copy closest to where they were picked.
    let best = -1;
    for (let i = text.indexOf(q); i >= 0; i = text.indexOf(q, i + 1)) if (best < 0 || Math.abs(i - hint) < Math.abs(best - hint)) best = i;
    return best;
  }
  return text.indexOf(q);
}

// Blocked people can't see each other's work any more.
export async function blockedPair(a: string, b: string) {
  const r = await blockBetween(a, b);
  return r.iBlocked || r.theyBlocked;
}

// Before anyone sends something to the other side (comment, reply, review
// request): the same account checks as a message (safety hold, updated
// legal documents, parental consent) and the message rate limits.
export async function sendCheck(userId: string, studentId?: string): Promise<string | null> {
  const { senderBlockReason } = await import("@/lib/messageSafety");
  const { gateBlockReason, minorPausedFor } = await import("@/lib/gate");
  const { RATE_LIMITS, rateLimit } = await import("@/lib/rateLimit");
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { role: true, safetyHoldAt: true } });
  if (!u) return "Not signed in.";
  const held = await senderBlockReason(u);
  if (held) return held;
  if (u.role === "BUYER" || u.role === "SELLER") {
    const gate = await gateBlockReason(userId);
    if (gate) return gate;
  }
  // Sending to a student under 18 whose parent hasn't consented (QC Dec 22).
  if (studentId && studentId !== userId) {
    const paused = await minorPausedFor(studentId);
    if (paused) return paused;
  }
  for (const limit of [RATE_LIMITS.messagesPerMinute, RATE_LIMITS.messagesPerDay]) {
    const r = await rateLimit(limit, userId);
    if (!r.ok) return "You're going a little fast. Please wait a moment and try again.";
  }
  return null;
}

// ---- Saving ----
// A new earlier version is kept at most this often per writer, so typing
// for an hour leaves a handful of versions rather than hundreds.
const KEEP_EVERY = 10 * 60_000;
const KEEP_MAX = 50;

type Content = { html?: string; sheet?: SheetData };
export type SaveOutcome = { version: number; updatedAt: Date } | { clash: true };

// Saves a draft's words or grid. `version` is the one the person started
// from: if someone else saved since, nothing is overwritten (clash). What
// was there before is kept in Earlier Versions, always when the last save
// was by someone else and otherwise every ten minutes.
export async function saveContent(docId: string, draftId: string, byId: string, c: Content, version: number | null, opts: { keep?: boolean } = {}): Promise<SaveOutcome | null> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"draft:" + draftId}))`;
    const d = await tx.writingDraft.findFirst({ where: { id: draftId, docId }, include: { saves: { orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true } } } });
    if (!d) return null;
    const same = c.sheet ? !!d.sheet && sameSheet(d.sheet as SheetData, c.sheet) : c.html === d.html;
    if (same) return { version: d.version, updatedAt: d.updatedAt };
    if (version !== null && version !== d.version) return { clash: true };
    const last = d.saves[0]?.createdAt.getTime() ?? d.createdAt.getTime();
    const hadWords = !!d.sheet || !!htmlToText(d.html);
    if (hadWords && (opts.keep || (d.savedById && d.savedById !== byId) || Date.now() - last > KEEP_EVERY)) {
      await tx.writingSave.create({ data: { draftId, html: d.html, sheet: (d.sheet ?? undefined) as Prisma.InputJsonValue | undefined, byId: d.savedById, createdAt: d.updatedAt } });
      const old = await tx.writingSave.findMany({ where: { draftId }, orderBy: { createdAt: "desc" }, skip: KEEP_MAX, select: { id: true } });
      if (old.length) await tx.writingSave.deleteMany({ where: { id: { in: old.map((x) => x.id) } } });
    }
    const saved = await tx.writingDraft.update({
      where: { id: draftId },
      data: { ...(c.sheet ? { sheet: c.sheet as unknown as Prisma.InputJsonValue } : { html: c.html }), version: { increment: 1 }, savedById: byId },
      select: { version: true, updatedAt: true },
    });
    await tx.writingDoc.update({ where: { id: docId }, data: { updatedAt: new Date(), editedById: byId } });
    return saved;
  });
}

// ---- Folders ----
export async function studentFolders(studentId: string) {
  return prisma.notebookFolder.findMany({ where: { studentId, deletedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true, parentId: true, planMentorId: true } });
}
type FolderRow = { id: string; parentId: string | null };
// A folder and everything inside it.
export function folderAndInside(folders: FolderRow[], id: string): string[] {
  const out = [id];
  for (let i = 0; i < out.length; i++) for (const f of folders) if (f.parentId === out[i] && !out.includes(f.id)) out.push(f.id);
  return out;
}
export function folderDepth(folders: FolderRow[], id: string | null): number {
  let n = 0;
  for (let at = id; at && n < 50; at = folders.find((f) => f.id === at)?.parentId ?? null) n++;
  return n;
}

// Everyone else who has this file open: the student and the mentors it's
// shared with (their page fetches it again).
export const othersOn = (doc: { studentId: string; shares: { mentorId: string }[] }, meId: string) => [doc.studentId, ...doc.shares.map((s) => s.mentorId)].filter((id) => id !== meId);
