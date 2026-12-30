import { NextResponse } from "next/server";
import { readBody } from "@/lib/body";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { activeOrderBetween, docForUser, logEvent, mentorAccess, sendCheck } from "@/lib/writing";
import { hoursLeftByMentor } from "@/lib/writingHours";
import { ESTIMATE_OPTIONS, LIMITS, minutesLabel } from "@/lib/writingRules";
import { SITE_URL, sendWritingReviewRequestedEmail } from "@/lib/email";
import { hoursLabel } from "@/lib/pricing";
import { sendLive } from "@/lib/realtime";
import { aiCheckAndFlag, checkNote } from "@/lib/messageSafety";
import { runAfterResponse } from "@/lib/request";

// "Ask <mentor> to review": { mentorId, estMinutes, note? }. Emails the
// mentor and drops a short note in the package's message thread.
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = await requireUser();
  if (me instanceof NextResponse) return me;
  const a = await docForUser(params.id, me);
  if (!a || a.viewer !== "student") return NextResponse.json({ error: "File not found" }, { status: 404 });
  if (a.doc.status === "FINAL") return NextResponse.json({ error: "This is marked final. Reopen it first." }, { status: 400 });
  const b = await readBody(req);
  const mentorId = String(b.mentorId || "");
  const share = a.doc.shares.find((s) => s.mentorId === mentorId);
  if (!share) return NextResponse.json({ error: "Share the file with this mentor first." }, { status: 400 });
  if ((await mentorAccess(mentorId, me.id)) !== "comment") return NextResponse.json({ error: "Your package with this mentor has ended. Buy more hours to ask for a review." }, { status: 400 });
  const est = Number(b.estMinutes);
  if (!ESTIMATE_OPTIONS.includes(est)) return NextResponse.json({ error: "Pick how long it should take." }, { status: 400 });
  const note = String(b.note || "").trim().slice(0, LIMITS.note) || null;
  const left = (await hoursLeftByMentor(me.id, [mentorId])).get(mentorId)?.left ?? 0;
  if (left <= 0) return NextResponse.json({ error: "You have no hours left with this mentor. Add hours on your package first." }, { status: 400 });
  const open = await prisma.writingRequest.findFirst({ where: { docId: a.doc.id, mentorId, closedAt: null } });
  if (open) return NextResponse.json({ error: "You already asked this mentor. Send a reminder instead." }, { status: 400 });
  const blocked = await sendCheck(me.id);
  if (blocked) return NextResponse.json({ error: blocked }, { status: 403 });

  // The file's name and the note go into their message thread, so they're checked like a message.
  const order = await activeOrderBetween(me.id, mentorId);
  const words = [a.doc.title, note].filter(Boolean).join("\n");
  const check = await checkNote(me.id, words, order?.conversationId ?? null);
  if ("error" in check) return NextResponse.json({ error: check.error }, { status: 400 });

  const request = await prisma.writingRequest.create({ data: { docId: a.doc.id, mentorId, estMinutes: est, note } });
  await prisma.writingDoc.update({ where: { id: a.doc.id }, data: { status: "ASKED" } });
  await logEvent(a.doc.id, me.id, "ASKED", `${share.mentor.name} (about ${minutesLabel(est)})`);

  const docUrl = `${SITE_URL}/dashboard/notebook/${a.doc.id}`;
  // A short note in their message thread, tagged with the package.
  if (order?.conversationId) {
    const body = `I asked you to review "${a.doc.title}" in my Notebook (about ${minutesLabel(est)}).${note ? `\n\n${note}` : ""}\n\n${docUrl}`;
    const message = await prisma.message.create({
      data: { body, conversationId: order.conversationId, senderId: me.id, orderId: order.id },
      include: { sender: { select: { id: true, name: true, role: true } } },
    });
    await prisma.conversation.update({ where: { id: order.conversationId }, data: { sellerUnread: { increment: 1 } } });
    await sendLive([me.id, mentorId], "message", { conversationId: order.conversationId, message });
  }
  await check.flag(request.id);
  runAfterResponse(() => aiCheckAndFlag(words, "message", { subjectUserId: me.id, refId: request.id }));
  const mentor = await prisma.user.findUnique({ where: { id: mentorId }, select: { email: true } });
  if (mentor) {
    await sendWritingReviewRequestedEmail(mentor.email, {
      studentName: a.doc.student.name,
      docTitle: a.doc.title,
      estimate: minutesLabel(est),
      note: note || "",
      hoursLeft: hoursLabel(left),
      docUrl,
    }).catch((err) => console.error("Writing review email failed", err));
  }
  await sendLive([mentorId], "writing", { docId: a.doc.id });
  return NextResponse.json({ ok: true });
}
