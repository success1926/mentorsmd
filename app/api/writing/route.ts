import { NextResponse } from "next/server";
import { STUDENT_PAUSED, minorPausedFor } from "@/lib/gate";
import { readBody } from "@/lib/body";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { SITE_URL } from "@/lib/email";
import { cleanHtml, docSummary, logEvent, mentorAccessForStudent, studentFolders, summaryInclude, textToHtml } from "@/lib/writing";
import { NB_SHEET_MAX, saveSheet, sheetProblem } from "@/lib/notebook/sheet";
import type { Prisma } from "@prisma/client";
import { hoursLeftByMentor } from "@/lib/writingHours";
import { LIMITS, WRITING_KINDS, isFileType, isKind } from "@/lib/writingRules";

export const dynamic = "force-dynamic";

// Deleted files can be put back for this long.
const KEEP_DELETED_DAYS = 30;

// The Notebook's lists (lib/writing.ts).
// Student: their files and folders, the mentors they can share with (and
// hours left with each), what they deleted lately, and the parent switch. Mentor: documents shared with
// them by students they still have access to.
export async function GET() {
  const me = await requireUser();
  if (me instanceof NextResponse) return me;

  if (me.role === "BUYER") {
    const deletedSince = new Date(Date.now() - KEEP_DELETED_DAYS * 86400_000);
    const [docs, access, user, folders, deleted] = await Promise.all([
      prisma.writingDoc.findMany({ where: { studentId: me.id, deletedAt: null }, orderBy: { updatedAt: "desc" }, include: summaryInclude }),
      mentorAccessForStudent(me.id),
      prisma.user.findUnique({ where: { id: me.id }, select: { minorStatus: true, writingParentView: true, writingParentToken: true } }),
      studentFolders(me.id),
      prisma.writingDoc.findMany({ where: { studentId: me.id, deletedAt: { gte: deletedSince } }, orderBy: { deletedAt: "desc" }, take: 100, select: { id: true, title: true, type: true, deletedAt: true } }),
    ]);
    const ids = [...access.keys()];
    const [people, hours] = await Promise.all([
      prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, photoUrl: true } }),
      hoursLeftByMentor(me.id, ids),
    ]);
    const mentors = people.map((p) => ({
      id: p.id,
      name: p.name,
      photoUrl: p.photoUrl,
      access: access.get(p.id),
      minutesLeft: hours.get(p.id)?.left ?? 0,
      minutesPurchased: hours.get(p.id)?.purchased ?? 0,
      packages: hours.get(p.id)?.packages ?? [],
    }));
    return NextResponse.json({
      role: "student",
      docs: docs.map((d) => docSummary(d)),
      mentors,
      folders,
      deleted,
      parent: { eligible: !user?.minorStatus || user.minorStatus === "CONSENTED", minor: !!user?.minorStatus, on: !!user?.writingParentView, link: user?.writingParentToken ? `${SITE_URL}/parent/notebook/${user.writingParentToken}` : null },
    });
  }

  if (me.role === "SELLER") {
    const shares = await prisma.writingShare.findMany({
      where: { mentorId: me.id, doc: { deletedAt: null } },
      include: { doc: { include: { ...summaryInclude, student: { select: { id: true, name: true } } } } },
    });
    // Keep only students this mentor still has access to.
    const byStudent = new Map<string, Awaited<ReturnType<typeof mentorAccessForStudent>>>();
    const docs = [];
    for (const s of shares) {
      const sid = s.doc.studentId;
      if (!byStudent.has(sid)) byStudent.set(sid, await mentorAccessForStudent(sid));
      const access = byStudent.get(sid)!.get(me.id);
      if (!access) continue;
      docs.push({ ...docSummary(s.doc, me.id), access });
    }
    docs.sort((a, b) => (a.request ? 0 : 1) - (b.request ? 0 : 1) || +new Date(b.updatedAt) - +new Date(a.updatedAt));
    const students = [...new Set(docs.map((d) => d.student!.id))];
    const hours = new Map<string, number>();
    for (const sid of students) hours.set(sid, (await hoursLeftByMentor(sid, [me.id])).get(me.id)?.left ?? 0);
    // Students they work with who haven't shared anything yet are listed too.
    const active = await prisma.order.findMany({ where: { sellerId: me.id, kind: { not: null }, status: "IN_ESCROW" }, select: { buyerId: true, buyer: { select: { id: true, name: true } } }, distinct: ["buyerId"] });
    const people = [];
    for (const o of active) {
      const access = byStudent.get(o.buyerId) ?? (await mentorAccessForStudent(o.buyerId));
      if (!access.get(me.id)) continue;
      if (!hours.has(o.buyerId)) hours.set(o.buyerId, (await hoursLeftByMentor(o.buyerId, [me.id])).get(me.id)?.left ?? 0);
      people.push(o.buyer);
    }
    return NextResponse.json({ role: "mentor", docs, students: people, hoursLeft: Object.fromEntries(hours) });
  }

  return NextResponse.json({ error: "The Notebook is for students and mentors." }, { status: 403 });
}

// A student starts a file: { title, type, folderId?, shares?: mentorIds, html? | text? | sheet?, and for an
// essay kind?, limitCount?, limitUnit? }.
export async function POST(req: Request) {
  const me = await requireUser();
  if (me instanceof NextResponse) return me;
  if (me.role !== "BUYER") return NextResponse.json({ error: "Only students can add files." }, { status: 403 });
  const b = await readBody(req);
  const title = String(b.title || "").trim().slice(0, LIMITS.title);
  if (!title) return NextResponse.json({ error: "Give it a name." }, { status: 400 });
  const type = isFileType(b.type) ? b.type : "ESSAY";
  const kind = WRITING_KINDS.find((k) => k.key === (isKind(b.kind) ? b.kind : type === "ESSAY" ? "OTHER" : "NOTES"))!;
  const folderId = typeof b.folderId === "string" ? b.folderId : null;
  if (folderId && !(await prisma.notebookFolder.count({ where: { id: folderId, studentId: me.id, deletedAt: null } }))) return NextResponse.json({ error: "That folder isn't there any more." }, { status: 400 });
  const access = await mentorAccessForStudent(me.id);
  const shares = [...new Set<string>((Array.isArray(b.shares) ? b.shares : []).filter((x: unknown) => typeof x === "string" && access.has(x)))];
  if (shares.length && (await minorPausedFor(me.id))) return NextResponse.json({ error: STUDENT_PAUSED }, { status: 403 });
  const limitCount = Number.isInteger(b.limitCount) && b.limitCount > 0 && b.limitCount <= 100000 ? b.limitCount : kind.limit;
  const limitUnit = b.limitUnit === "WORDS" || b.limitUnit === "CHARS" ? b.limitUnit : kind.unit;
  const count = await prisma.writingDoc.count({ where: { studentId: me.id, deletedAt: null } });
  if (count >= LIMITS.docsPerStudent) return NextResponse.json({ error: "You have too many files. Delete some you don't need." }, { status: 400 });
  const problem = type === "SHEET" && b.sheet ? sheetProblem(b.sheet) : null;
  if (problem) return NextResponse.json({ error: problem }, { status: 400 });
  const sheet = type === "SHEET" ? saveSheet(b.sheet ?? { cols: ["", "", "", "", "", ""], rows: Array.from({ length: 20 }, () => ["", "", "", "", "", ""]), fmt: { z: [0, 0] } }, NB_SHEET_MAX) : null;
  const html = sheet ? "" : typeof b.html === "string" ? cleanHtml(b.html) : textToHtml(String(b.text || ""));
  if (html.length > LIMITS.html) return NextResponse.json({ error: "That's too long to save." }, { status: 400 });

  const doc = await prisma.writingDoc.create({
    data: {
      studentId: me.id,
      title,
      type,
      kind: kind.key,
      folder: kind.folder,
      folderId,
      limitCount: type === "ESSAY" ? limitCount ?? null : null,
      limitUnit: type === "ESSAY" && limitCount ? limitUnit || "CHARS" : null,
      drafts: { create: { name: "Draft 1", isMain: true, html, sheet: (sheet ?? undefined) as unknown as Prisma.InputJsonValue | undefined } },
      shares: { create: shares.map((mentorId) => ({ mentorId })) },
    },
  });
  await logEvent(doc.id, me.id, "CREATED", title);
  return NextResponse.json({ id: doc.id });
}
