import { NextResponse } from "next/server";
import { readBody } from "@/lib/body";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { anchorOf, docForUser, logEvent, sendCheck } from "@/lib/writing";
import { aiCheckAndFlag } from "@/lib/messageSafety";
import { runAfterResponse } from "@/lib/request";
import { sendLive } from "@/lib/realtime";
import { LIMITS } from "@/lib/writingRules";

// A mentor highlights words in the main draft and comments:
// { quote, anchor?, body }. Mentors only (they never edit the text).
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = await requireUser();
  if (me instanceof NextResponse) return me;
  const a = await docForUser(params.id, me);
  if (!a) return NextResponse.json({ error: "Document not found" }, { status: 404 });
  if (!a.canComment) {
    return NextResponse.json({ error: a.viewer === "mentor" ? "Your package with this student has ended, so you can read but not comment." : "Only mentors start comments. Reply to theirs instead." }, { status: 403 });
  }
  const b = await readBody(req);
  const quote = String(b.quote || "").replace(/\s+/g, " ").trim().slice(0, LIMITS.quote);
  const body = String(b.body || "").trim();
  if (!quote) return NextResponse.json({ error: "Highlight the words you're commenting on." }, { status: 400 });
  if (!body) return NextResponse.json({ error: "Write a comment." }, { status: 400 });
  if (body.length > LIMITS.comment) return NextResponse.json({ error: `Comments can be up to ${LIMITS.comment} characters.` }, { status: 400 });
  const main = await prisma.writingDraft.findFirst({ where: { docId: a.doc.id, isMain: true }, select: { html: true } });
  const anchor = anchorOf(main?.html || "", quote, Number.isInteger(b.anchor) ? b.anchor : undefined);
  if (anchor < 0) return NextResponse.json({ error: "Those words aren't in the main draft any more. Reload and try again." }, { status: 400 });
  const blocked = await sendCheck(me.id, a.doc.studentId);
  if (blocked) return NextResponse.json({ error: blocked }, { status: 403 });

  const thread = await prisma.writingThread.create({
    data: { docId: a.doc.id, authorId: me.id, quote, anchor, replies: { create: { authorId: me.id, body } } },
  });
  await prisma.writingDoc.update({ where: { id: a.doc.id }, data: { updatedAt: new Date() } });
  await logEvent(a.doc.id, me.id, "COMMENTED", quote.slice(0, 80));
  runAfterResponse(() => aiCheckAndFlag(body, "message", { subjectUserId: me.id, refId: thread.id }));
  await sendLive([a.doc.studentId], "writing", { docId: a.doc.id });
  return NextResponse.json({ id: thread.id });
}
