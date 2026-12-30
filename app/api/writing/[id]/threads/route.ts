import { NextResponse } from "next/server";
import { readBody } from "@/lib/body";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { anchorOf, docForUser, logEvent, sendCheck } from "@/lib/writing";
import { aiCheckAndFlag, checkNote } from "@/lib/messageSafety";
import { runAfterResponse } from "@/lib/request";
import { sendLive } from "@/lib/realtime";
import { LIMITS } from "@/lib/writingRules";

// Highlight words and comment: { quote, anchor?, body, mentorId? }. A
// mentor's comment is between them and the student. A student's is for one
// mentor it's shared with (mentorId), or a note to themself.
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = await requireUser();
  if (me instanceof NextResponse) return me;
  const a = await docForUser(params.id, me);
  if (!a) return NextResponse.json({ error: "File not found" }, { status: 404 });
  if (!a.canComment) {
    return NextResponse.json({ error: "You can't comment on this file." }, { status: 403 });
  }
  const b = await readBody(req);
  const quote = String(b.quote || "").trim().slice(0, LIMITS.quote);
  const body = String(b.body || "").trim();
  if (!quote) return NextResponse.json({ error: "Highlight the words you're commenting on." }, { status: 400 });
  if (!body) return NextResponse.json({ error: "Write a comment." }, { status: 400 });
  if (body.length > LIMITS.comment) return NextResponse.json({ error: `Comments can be up to ${LIMITS.comment} characters.` }, { status: 400 });
  const mentorId = a.viewer === "mentor" ? me.id : a.doc.shares.length === 1 ? a.doc.shares[0].mentorId : a.doc.shares.find((s) => s.mentorId === b.mentorId)?.mentorId ?? null;
  if (a.viewer === "student" && a.doc.shares.length > 1 && !mentorId) return NextResponse.json({ error: "Pick which mentor this is for." }, { status: 400 });
  const main = await prisma.writingDraft.findFirst({ where: { docId: a.doc.id, isMain: true }, select: { html: true } });
  const anchor = anchorOf(main?.html || "", quote, Number.isInteger(b.anchor) ? b.anchor : undefined);
  if (anchor < 0) return NextResponse.json({ error: "Those words aren't in the main draft any more. Reload and try again." }, { status: 400 });
  const blocked = await sendCheck(me.id, a.doc.studentId);
  if (blocked) return NextResponse.json({ error: blocked }, { status: 403 });
  const check = await checkNote(me.id, body);
  if ("error" in check) return NextResponse.json({ error: check.error }, { status: 400 });

  const thread = await prisma.writingThread.create({
    data: { docId: a.doc.id, authorId: me.id, mentorId, quote, anchor, replies: { create: { authorId: me.id, body } } },
  });
  await prisma.writingDoc.update({ where: { id: a.doc.id }, data: { updatedAt: new Date() } });
  await logEvent(a.doc.id, me.id, "COMMENTED", quote.slice(0, 80));
  await check.flag(thread.id);
  runAfterResponse(() => aiCheckAndFlag(body, "message", { subjectUserId: me.id, refId: thread.id }));
  await sendLive([a.doc.studentId, mentorId || ""].filter((id) => id && id !== me.id), "writing", { docId: a.doc.id });
  return NextResponse.json({ id: thread.id });
}
