import { NextResponse } from "next/server";
import { readBody } from "@/lib/body";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { docForUser, logEvent, noFile, sendCheck } from "@/lib/writing";
import { aiCheckAndFlag, checkNote } from "@/lib/messageSafety";
import { runAfterResponse } from "@/lib/request";
import { sendLive } from "@/lib/realtime";
import { LIMITS } from "@/lib/writingRules";

// On a comment thread: { action: "reply", body } | { action: "resolve" } |
// { action: "reopen" }. The student and the mentor it's between can do
// all three (a mentor only while their package is active).
export async function POST(req: Request, props: { params: Promise<{ threadId: string }> }) {
  const params = await props.params;
  const me = await requireUser();
  if (me instanceof NextResponse) return me;
  const thread = await prisma.writingThread.findUnique({ where: { id: params.threadId }, select: { id: true, docId: true, authorId: true, mentorId: true, resolvedAt: true, quote: true } });
  if (!thread) return NextResponse.json({ error: "Comment not found" }, { status: 404 });
  const a = await docForUser(thread.docId, me);
  if (!a) return noFile(thread.docId, me, "Comment not found");
  if (a.viewer === "mentor" && thread.authorId !== me.id && thread.mentorId !== me.id) return NextResponse.json({ error: "Comment not found" }, { status: 404 });
  if (!a.canReply) return NextResponse.json({ error: "Your package with this student has ended, so you can read but not reply." }, { status: 403 });
  const b = await readBody(req);
  const notify = [a.doc.studentId, thread.authorId, thread.mentorId].filter((id): id is string => !!id && id !== me.id);

  if (b.action === "reply") {
    const body = String(b.body || "").trim();
    if (!body) return NextResponse.json({ error: "Write a reply." }, { status: 400 });
    if (body.length > LIMITS.comment) return NextResponse.json({ error: `Replies can be up to ${LIMITS.comment} characters.` }, { status: 400 });
    const blocked = await sendCheck(me.id, a.doc.studentId);
    if (blocked) return NextResponse.json({ error: blocked }, { status: 403 });
    const check = await checkNote(me.id, body);
    if ("error" in check) return NextResponse.json({ error: check.error }, { status: 400 });
    const reply = await prisma.writingReply.create({ data: { threadId: thread.id, authorId: me.id, body } });
    if (thread.resolvedAt) await prisma.writingThread.update({ where: { id: thread.id }, data: { resolvedAt: null, resolvedById: null } });
    await prisma.writingDoc.update({ where: { id: thread.docId }, data: { updatedAt: new Date() } });
    await logEvent(thread.docId, me.id, "REPLIED", thread.quote.slice(0, 80));
    await check.flag(reply.id);
    runAfterResponse(() => aiCheckAndFlag(body, "message", { subjectUserId: me.id, refId: reply.id }));
  } else if (b.action === "resolve") {
    if (!thread.resolvedAt) {
      await prisma.writingThread.update({ where: { id: thread.id }, data: { resolvedAt: new Date(), resolvedById: me.id } });
      await logEvent(thread.docId, me.id, "RESOLVED", thread.quote.slice(0, 80));
    }
  } else if (b.action === "reopen") {
    if (thread.resolvedAt) {
      await prisma.writingThread.update({ where: { id: thread.id }, data: { resolvedAt: null, resolvedById: null } });
      await logEvent(thread.docId, me.id, "REOPENED", thread.quote.slice(0, 80));
    }
  } else {
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  }
  await sendLive(notify, "writing", { docId: thread.docId });
  return NextResponse.json({ ok: true });
}
