import { NextResponse } from "next/server";
import { readBody } from "@/lib/body";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { docForUser, docPayload, logEvent, mentorAccessForStudent } from "@/lib/writing";
import { hoursLeftByMentor } from "@/lib/writingHours";
import { STUDENT_PAUSED, minorPausedFor } from "@/lib/gate";
import { LIMITS, isFolder } from "@/lib/writingRules";

export const dynamic = "force-dynamic";

// One document, as the student or a mentor it's shared with sees it
// (lib/writing.ts docPayload). Admins use /api/admin/writing/[id].
export async function GET(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = await requireUser();
  if (me instanceof NextResponse) return me;
  const a = await docForUser(params.id, me);
  if (!a) return NextResponse.json({ error: "Document not found" }, { status: 404 });
  const mentorIds = a.viewer === "mentor" ? [me.id] : a.doc.shares.map((s) => s.mentorId);
  // The student also gets every mentor they could share with (and their hours).
  const [payload, access] = await Promise.all([docPayload(a, me.id), a.viewer === "student" ? mentorAccessForStudent(me.id) : Promise.resolve(new Map())]);
  const allIds = Array.from(new Set([...mentorIds, ...access.keys()]));
  const [hours, people] = await Promise.all([
    hoursLeftByMentor(a.doc.studentId, allIds),
    access.size ? prisma.user.findMany({ where: { id: { in: [...access.keys()] } }, select: { id: true, name: true } }) : Promise.resolve([]),
  ]);
  const shareable = people.map((p) => ({ id: p.id, name: p.name, access: access.get(p.id)!, minutesLeft: hours.get(p.id)?.left ?? 0 }));
  return NextResponse.json({ ...payload, hoursLeft: Object.fromEntries([...hours].filter(([k]) => mentorIds.includes(k)).map(([k, v]) => [k, v.left])), shareable });
}

// The student changes the document: details, sharing, or final/reopen.
// { title?, school?, folder?, limitCount?, limitUnit? } | { shares: mentorIds[] } | { status: "FINAL" | "DRAFTING" }
export async function PATCH(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = await requireUser();
  if (me instanceof NextResponse) return me;
  const a = await docForUser(params.id, me);
  if (!a || a.viewer !== "student") return NextResponse.json({ error: "Document not found" }, { status: 404 });
  const b = await readBody(req);
  const doc = a.doc;

  if (Array.isArray(b.shares)) {
    const want = new Set<string>(b.shares.filter((x: unknown) => typeof x === "string"));
    const access = await mentorAccessForStudent(me.id);
    const had = new Set(doc.shares.map((s) => s.mentorId));
    const add = [...want].filter((id) => !had.has(id));
    const remove = [...had].filter((id) => !want.has(id));
    // Paused (waiting for a parent's consent): they can stop sharing, not start.
    if (add.length && (await minorPausedFor(me.id))) return NextResponse.json({ error: STUDENT_PAUSED }, { status: 403 });
    for (const id of add) {
      if (access.get(id) !== "comment") return NextResponse.json({ error: "You can only share with mentors you have an active package with." }, { status: 400 });
    }
    const names = new Map((await prisma.user.findMany({ where: { id: { in: [...add, ...remove] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
    await prisma.$transaction([
      ...add.map((mentorId) => prisma.writingShare.create({ data: { docId: doc.id, mentorId } })),
      prisma.writingShare.deleteMany({ where: { docId: doc.id, mentorId: { in: remove } } }),
      prisma.writingRequest.updateMany({ where: { docId: doc.id, mentorId: { in: remove }, closedAt: null }, data: { closedAt: new Date() } }),
    ]);
    for (const id of add) await logEvent(doc.id, me.id, "SHARED", names.get(id));
    for (const id of remove) await logEvent(doc.id, me.id, "UNSHARED", names.get(id));
    // No one left to wait on: back to drafting.
    const open = await prisma.writingRequest.count({ where: { docId: doc.id, closedAt: null } });
    if (doc.status === "ASKED" && !open) await prisma.writingDoc.update({ where: { id: doc.id }, data: { status: "DRAFTING" } });
    else await prisma.writingDoc.update({ where: { id: doc.id }, data: { updatedAt: new Date() } });
    return NextResponse.json({ ok: true });
  }

  if (b.status === "FINAL" || b.status === "DRAFTING") {
    if (b.status === "FINAL") {
      await prisma.writingRequest.updateMany({ where: { docId: doc.id, closedAt: null }, data: { closedAt: new Date() } });
      await prisma.writingDoc.update({ where: { id: doc.id }, data: { status: "FINAL" } });
      await logEvent(doc.id, me.id, "FINAL");
    } else if (doc.status === "FINAL") {
      await prisma.writingDoc.update({ where: { id: doc.id }, data: { status: "DRAFTING" } });
      await logEvent(doc.id, me.id, "REOPENED_DOC");
    }
    return NextResponse.json({ ok: true });
  }

  const data: Record<string, unknown> = {};
  if (typeof b.title === "string") {
    const t = b.title.trim().slice(0, LIMITS.title);
    if (!t) return NextResponse.json({ error: "Give the document a title." }, { status: 400 });
    data.title = t;
  }
  if (b.folder !== undefined) {
    if (!isFolder(b.folder)) return NextResponse.json({ error: "Pick a folder." }, { status: 400 });
    data.folder = b.folder;
  }
  if (b.school !== undefined) data.school = String(b.school || "").trim().slice(0, LIMITS.school) || null;
  if (b.limitCount !== undefined) {
    const n = b.limitCount === null || b.limitCount === "" ? null : Number(b.limitCount);
    if (n !== null && (!Number.isInteger(n) || n < 1 || n > 100000)) return NextResponse.json({ error: "The limit should be a whole number." }, { status: 400 });
    data.limitCount = n;
    data.limitUnit = n ? (b.limitUnit === "WORDS" ? "WORDS" : "CHARS") : null;
  }
  if (!Object.keys(data).length) return NextResponse.json({ error: "Nothing to change." }, { status: 400 });
  if ((data.folder ?? doc.folder) !== "SECONDARIES") data.school = null;
  await prisma.writingDoc.update({ where: { id: doc.id }, data });
  await logEvent(doc.id, me.id, "RENAMED", (data.title as string) || null);
  return NextResponse.json({ ok: true });
}

// The student deletes a document. It's kept (hidden) so hour entries and
// History still point at something.
export async function DELETE(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = await requireUser();
  if (me instanceof NextResponse) return me;
  const a = await docForUser(params.id, me);
  if (!a || a.viewer !== "student") return NextResponse.json({ error: "Document not found" }, { status: 404 });
  await prisma.$transaction([
    prisma.writingDoc.update({ where: { id: a.doc.id }, data: { deletedAt: new Date() } }),
    prisma.writingRequest.updateMany({ where: { docId: a.doc.id, closedAt: null }, data: { closedAt: new Date() } }),
    prisma.writingShare.deleteMany({ where: { docId: a.doc.id } }),
  ]);
  await logEvent(a.doc.id, me.id, "DELETED");
  return NextResponse.json({ ok: true });
}
