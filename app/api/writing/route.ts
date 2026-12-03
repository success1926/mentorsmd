import { NextResponse } from "next/server";
import { readBody } from "@/lib/body";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { cleanHtml, docSummary, logEvent, mentorAccessForStudent, summaryInclude, textToHtml } from "@/lib/writing";
import { hoursLeftByMentor } from "@/lib/writingHours";
import { LIMITS, WRITING_KINDS, isFolder, isKind } from "@/lib/writingRules";

export const dynamic = "force-dynamic";

// Writing Room lists (lib/writing.ts).
// Student: their documents, the mentors they can share with (and hours
// left with each), and the parent switch. Mentor: documents shared with
// them by students they still have access to.
export async function GET() {
  const me = await requireUser();
  if (me instanceof NextResponse) return me;

  if (me.role === "BUYER") {
    const [docs, access, user] = await Promise.all([
      prisma.writingDoc.findMany({ where: { studentId: me.id, deletedAt: null }, orderBy: { updatedAt: "desc" }, include: summaryInclude }),
      mentorAccessForStudent(me.id),
      prisma.user.findUnique({ where: { id: me.id }, select: { minorStatus: true, writingParentView: true } }),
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
      parent: { eligible: user?.minorStatus === "CONSENTED", on: !!user?.writingParentView },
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
    return NextResponse.json({ role: "mentor", docs, hoursLeft: Object.fromEntries(hours) });
  }

  return NextResponse.json({ error: "The Writing Room is for students and mentors." }, { status: 403 });
}

// A student starts a document: { title, kind, folder?, school?, limitCount?, limitUnit?, text? }.
export async function POST(req: Request) {
  const me = await requireUser();
  if (me instanceof NextResponse) return me;
  if (me.role !== "BUYER") return NextResponse.json({ error: "Only students can add documents." }, { status: 403 });
  const b = await readBody(req);
  const title = String(b.title || "").trim().slice(0, LIMITS.title);
  if (!title) return NextResponse.json({ error: "Give the document a title." }, { status: 400 });
  if (!isKind(b.kind)) return NextResponse.json({ error: "Pick what kind of writing this is." }, { status: 400 });
  const kind = WRITING_KINDS.find((k) => k.key === b.kind)!;
  const folder = isFolder(b.folder) ? b.folder : kind.folder;
  const school = folder === "SECONDARIES" ? String(b.school || "").trim().slice(0, LIMITS.school) || null : null;
  const limitCount = Number.isInteger(b.limitCount) && b.limitCount > 0 && b.limitCount <= 100000 ? b.limitCount : kind.limit;
  const limitUnit = b.limitUnit === "WORDS" || b.limitUnit === "CHARS" ? b.limitUnit : kind.unit;
  const count = await prisma.writingDoc.count({ where: { studentId: me.id, deletedAt: null } });
  if (count >= LIMITS.docsPerStudent) return NextResponse.json({ error: "You have too many documents. Delete some you don't need." }, { status: 400 });
  const html = typeof b.html === "string" ? cleanHtml(b.html) : textToHtml(String(b.text || ""));
  if (html.length > LIMITS.html) return NextResponse.json({ error: "That's too long to save." }, { status: 400 });

  const doc = await prisma.writingDoc.create({
    data: {
      studentId: me.id,
      title,
      kind: kind.key,
      folder,
      school,
      limitCount: limitCount ?? null,
      limitUnit: limitCount ? limitUnit || "CHARS" : null,
      drafts: { create: { name: "Draft 1", isMain: true, html } },
    },
  });
  await logEvent(doc.id, me.id, "CREATED", title);
  return NextResponse.json({ id: doc.id });
}
