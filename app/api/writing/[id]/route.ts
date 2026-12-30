import { NextResponse } from "next/server";
import { readBody } from "@/lib/body";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { sendLive } from "@/lib/realtime";
import { docForUser, docPayload, logEvent, mentorAccessForStudent, noFile, othersOn, saveBlock, shareBlock, sharedNow } from "@/lib/writing";
import { hoursLeftByMentor } from "@/lib/writingHours";
import { LIMITS } from "@/lib/writingRules";

export const dynamic = "force-dynamic";

// One file, as the student or a mentor it's shared with sees it
// (lib/writing.ts docPayload). Admins use /api/admin/writing/[id].
export async function GET(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = await requireUser();
  if (me instanceof NextResponse) return me;
  const a = await docForUser(params.id, me);
  if (!a) return noFile(params.id, me);
  const mentorIds = a.viewer === "mentor" ? [me.id] : a.doc.shares.map((s) => s.mentorId);
  // The student also gets every mentor they could share with (and their hours).
  const [payload, access] = await Promise.all([docPayload(a, me.id), a.viewer === "student" ? mentorAccessForStudent(me.id) : Promise.resolve(new Map())]);
  const allIds = Array.from(new Set([...mentorIds, ...access.keys()]));
  const [hours, people] = await Promise.all([
    hoursLeftByMentor(a.doc.studentId, allIds),
    access.size ? prisma.user.findMany({ where: { id: { in: [...access.keys()] } }, select: { id: true, name: true, photoUrl: true } }) : Promise.resolve([]),
  ]);
  const shareable = people.map((p) => ({ id: p.id, name: p.name, photoUrl: p.photoUrl, access: access.get(p.id)!, minutesLeft: hours.get(p.id)?.left ?? 0 }));
  return NextResponse.json({ ...payload, hoursLeft: Object.fromEntries([...hours].filter(([k]) => mentorIds.includes(k)).map(([k, v]) => [k, v.left])), shareable });
}

// The student changes the document: details, sharing, or final/reopen.
// { title?, limitCount?, limitUnit? } | { shares: mentorIds[] } | { status: "FINAL" | "DRAFTING" }
export async function PATCH(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = await requireUser();
  if (me instanceof NextResponse) return me;
  const a = await docForUser(params.id, me);
  if (!a || a.viewer !== "student") return NextResponse.json({ error: "File not found" }, { status: 404 });
  const b = await readBody(req);
  const doc = a.doc;

  if (Array.isArray(b.shares)) {
    const want = new Set<string>(b.shares.filter((x: unknown) => typeof x === "string"));
    const access = await mentorAccessForStudent(me.id);
    const had = new Set(doc.shares.map((s) => s.mentorId));
    const add = [...want].filter((id) => !had.has(id));
    const remove = [...had].filter((id) => !want.has(id));
    // Paused (waiting for a parent's consent, or a safety hold): they can stop sharing, not start.
    const paused = add.length ? await shareBlock(me.id) : null;
    if (paused) return NextResponse.json({ error: paused }, { status: 403 });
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
    await sendLive([...add, ...remove], "writing", { docId: doc.id });
    return NextResponse.json({ ok: true });
  }

  if (doc.type === "ESSAY" && (b.status === "FINAL" || b.status === "DRAFTING")) {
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
    if (!t) return NextResponse.json({ error: "Give it a name." }, { status: 400 });
    data.title = t;
    // Mentors see the name too.
    const blocked = await saveBlock(a, me.id, await sharedNow(doc));
    if (blocked) return NextResponse.json({ error: blocked }, { status: 403 });
  }
  if (b.limitCount !== undefined && doc.type === "ESSAY") {
    const n = b.limitCount === null || b.limitCount === "" ? null : Number(b.limitCount);
    if (n !== null && (!Number.isInteger(n) || n < 1 || n > 100000)) return NextResponse.json({ error: "The limit should be a whole number." }, { status: 400 });
    data.limitCount = n;
    data.limitUnit = n ? (b.limitUnit === "WORDS" ? "WORDS" : "CHARS") : null;
  }
  if (!Object.keys(data).length) return NextResponse.json({ error: "Nothing to change." }, { status: 400 });
  await prisma.writingDoc.update({ where: { id: doc.id }, data });
  await logEvent(doc.id, me.id, "RENAMED", (data.title as string) || null);
  return NextResponse.json({ ok: true });
}

// The student deletes a file. It's kept (hidden): they can put it back for
// 30 days, and hour entries and History still point at something.
export async function DELETE(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = await requireUser();
  if (me instanceof NextResponse) return me;
  const a = await docForUser(params.id, me);
  if (!a || a.viewer !== "student") return NextResponse.json({ error: "File not found" }, { status: 404 });
  await prisma.$transaction([
    prisma.writingDoc.update({ where: { id: a.doc.id }, data: { deletedAt: new Date() } }),
    prisma.writingRequest.updateMany({ where: { docId: a.doc.id, closedAt: null }, data: { closedAt: new Date() } }),
  ]);
  await logEvent(a.doc.id, me.id, "DELETED");
  await sendLive(othersOn(a.doc, me.id), "writing", { docId: a.doc.id });
  return NextResponse.json({ ok: true });
}
