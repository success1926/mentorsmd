// Writing Room (Nov 2026), server side. Students write essays on the site
// (drafts with a ★ main draft), share each document with mentors they've
// booked hours with, and those mentors highlight and comment (never edit).
// Mentors log their time from the document; it comes out of the student's
// hours like any written work (lib/hourLog.ts). Admins (permission
// "writing") read everything. A student under 18 with parental consent can
// let that parent read along on the parent page.
//
// Who sees what:
//  - student: all their own documents, every draft, every comment.
//  - mentor: documents shared with them, main draft only, only the comment
//    threads they started (other mentors' advice stays private). They can
//    comment while the student has an active package with them, and read
//    for READ_ONLY_DAYS after the last one ends.
//  - admin: everything, read-only, plus History.
//  - parent (no account, the private parent page): shared documents only
//    (not "Only me"), main draft and comments, read-only, while the student
//    has the switch on.
// Pure rules (kinds, limits, counts) are in lib/writingRules.ts.
import { prisma } from "@/lib/prisma";
import { blockBetween } from "@/lib/blocks";
import { hoursSummary } from "@/lib/hours";
import { READ_ONLY_DAYS, htmlToParagraphs, htmlToText } from "@/lib/writingRules";

export type WritingViewer = "student" | "mentor" | "admin" | "parent";
export type MentorAccess = "comment" | "read" | null;

export class WritingError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

export { cleanHtml, textToHtml } from "@/lib/writingRules";



// ---- Which mentors a student can share with, and for how long ----
// Per mentor: "comment" while any hours package with them is active,
// "read" for READ_ONLY_DAYS after the last one ended, otherwise nothing.
// Blocked pairs get nothing.
export async function mentorAccessForStudent(studentId: string, now = new Date()) {
  const orders = await prisma.order.findMany({
    where: { buyerId: studentId, kind: { not: null }, status: { in: ["IN_ESCROW", "COMPLETED", "RELEASED", "REFUNDED"] } },
    select: { sellerId: true, status: true, createdAt: true, completedAt: true, refundedAt: true, markedCompleteAt: true },
  });
  const map = new Map<string, MentorAccess>();
  const cutoff = now.getTime() - READ_ONLY_DAYS * 24 * 3600 * 1000;
  for (const o of orders) {
    if (o.status === "IN_ESCROW") {
      map.set(o.sellerId, "comment");
      continue;
    }
    if (map.get(o.sellerId) === "comment") continue;
    const ended = (o.completedAt || o.refundedAt || o.markedCompleteAt || o.createdAt).getTime();
    if (ended >= cutoff) map.set(o.sellerId, "read");
  }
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
  canEdit: boolean; // the student, unless it's final
  canComment: boolean; // a mentor with an active package
  canReply: boolean; // student, or a mentor with access
  mentorAccess: MentorAccess;
};

async function loadDocRow(id: string) {
  return prisma.writingDoc.findFirst({
    where: { id, deletedAt: null },
    include: {
      student: { select: { id: true, name: true, photoUrl: true, minorStatus: true, writingParentView: true, deletedAt: true } },
      shares: { include: { mentor: { select: { id: true, name: true, photoUrl: true } } }, orderBy: { createdAt: "asc" } },
    },
  });
}

export async function docForUser(id: string, user: { id: string; role: string }, adminCanRead = false): Promise<DocAccess | null> {
  const doc = await loadDocRow(id);
  if (!doc) return null;
  if (doc.studentId === user.id) {
    return { doc, viewer: "student", canEdit: doc.status !== "FINAL", canComment: false, canReply: true, mentorAccess: null };
  }
  if (user.role === "SELLER" && doc.shares.some((s) => s.mentorId === user.id)) {
    const access = await mentorAccess(user.id, doc.studentId);
    if (!access) return null;
    return { doc, viewer: "mentor", canEdit: false, canComment: access === "comment", canReply: access === "comment", mentorAccess: access };
  }
  if (user.role === "ADMIN" && adminCanRead) {
    return { doc, viewer: "admin", canEdit: false, canComment: false, canReply: false, mentorAccess: null };
  }
  return null;
}

// What a parent may see: the switch is on, consent is in place, and the
// document is shared with at least one mentor (not "Only me").
export function parentCanSee(doc: { shares: unknown[]; student: { writingParentView: boolean; minorStatus: string | null } }) {
  return doc.student.writingParentView && doc.student.minorStatus === "CONSENTED" && doc.shares.length > 0;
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
      where: { docId: doc.id, ...(viewer === "mentor" ? { authorId: meId || "-" } : {}) },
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
  const mentorIds = doc.shares.map((s) => s.mentorId);
  // Colour per mentor, so the student can tell two mentors' comments apart.
  const tone = (authorId: string) => Math.max(0, mentorIds.indexOf(authorId)) % 4;
  const shares = viewer === "mentor" ? doc.shares.filter((s) => s.mentorId === meId) : doc.shares;
  return {
    doc: {
      id: doc.id,
      title: doc.title,
      kind: doc.kind,
      folder: doc.folder,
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
    drafts: drafts.map((d) => ({ id: d.id, name: d.name, isMain: d.isMain, html: d.html, paragraphs: htmlToParagraphs(d.html), updatedAt: d.updatedAt })),
    threads: threadsRaw.map((t) => ({
      id: t.id,
      quote: t.quote,
      anchor: t.anchor,
      createdAt: t.createdAt,
      resolvedAt: t.resolvedAt,
      resolvedBy: t.resolvedBy ? { id: t.resolvedBy.id, name: t.resolvedBy.name } : null,
      author: { id: t.author.id, name: t.author.name },
      tone: tone(t.author.id),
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
    id: string; title: string; kind: string; folder: string; school: string | null; status: string; updatedAt: Date;
    limitCount: number | null; limitUnit: string | null;
    shares: { mentorId: string; mentor: { name: string; photoUrl?: string | null } }[];
    threads?: { resolvedAt: Date | null; authorId: string }[];
    requests?: { mentorId: string; estMinutes: number; note: string | null; createdAt: Date; closedAt: Date | null }[];
    student?: { id: string; name: string };
  },
  forMentorId?: string
) {
  const threads = (d.threads || []).filter((t) => !forMentorId || t.authorId === forMentorId);
  const req = (d.requests || []).find((r) => !r.closedAt && (!forMentorId || r.mentorId === forMentorId));
  return {
    id: d.id,
    title: d.title,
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
  threads: { select: { resolvedAt: true, authorId: true } },
  requests: { where: { closedAt: null }, select: { mentorId: true, estMinutes: true, note: true, createdAt: true, closedAt: true } },
} as const;

// Where the highlighted words sit in the main draft's text (for ordering
// comments and finding the right copy when the words appear twice).
export function anchorOf(html: string, quote: string, hint?: number) {
  const text = htmlToText(html).replace(/\s+/g, " ");
  const q = quote.replace(/\s+/g, " ").trim();
  if (!q) return -1;
  if (typeof hint === "number" && hint >= 0) {
    const near = text.indexOf(q, Math.max(0, hint - 50));
    if (near >= 0) return near;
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
