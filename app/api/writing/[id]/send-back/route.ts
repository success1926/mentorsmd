import { minorPausedFor } from "@/lib/gate";
import { NextResponse } from "next/server";
import { readBody } from "@/lib/body";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { activeOrderBetween, docForUser, logEvent, noFile } from "@/lib/writing";
import { hoursLeftByMentor } from "@/lib/writingHours";
import { HoursError, logWrittenWork } from "@/lib/hourLog";
import { LIMITS, LOG_OPTIONS, minutesLabel } from "@/lib/writingRules";
import { SITE_URL, sendWritingSentBackEmail } from "@/lib/email";
import { hoursLabel } from "@/lib/pricing";
import { sendLive } from "@/lib/realtime";

// "Log Time" on any file, or finishing a review the student asked for: { minutes: 30 | 60 | 0, note? }. Logs the time as
// written work on their active package with the student (linked to this
// document, so it shows in the hours log with its name), closes the review
// request and emails the student. 0 = send back without logging time.
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = await requireUser();
  if (me instanceof NextResponse) return me;
  const a = await docForUser(params.id, me);
  if (!a) return noFile(params.id, me);
  if (a.viewer !== "mentor") return NextResponse.json({ error: "File not found" }, { status: 404 });
  if (!a.mentorAccess) return NextResponse.json({ error: "Your package with this student has ended." }, { status: 403 });
  const b = await readBody(req);
  const minutes = Number(b.minutes);
  if (minutes !== 0 && !(LOG_OPTIONS as readonly number[]).includes(minutes)) return NextResponse.json({ error: "Log 30 or 60 minutes (or none)." }, { status: 400 });
  const note = String(b.note || "").trim().slice(0, LIMITS.note);
  const paused = await minorPausedFor(a.doc.studentId);
  if (paused) return NextResponse.json({ error: paused }, { status: 403 });

  if (minutes) {
    const order = await activeOrderBetween(a.doc.studentId, me.id, minutes);
    if (!order) return NextResponse.json({ error: "There's no active package with this student to log time on." }, { status: 400 });
    try {
      await logWrittenWork(order.id, me.id, {
        minutes,
        workDate: new Date(),
        note: `Notebook: ${a.doc.title}${note ? `. ${note}` : ""}`.slice(0, 1000),
        writingDocId: a.doc.id,
        skipStudentEmail: true,
      });
    } catch (err) {
      if (err instanceof HoursError) return NextResponse.json({ error: err.message }, { status: err.status });
      throw err;
    }
  }

  const asked = await prisma.writingRequest.updateMany({ where: { docId: a.doc.id, mentorId: me.id, closedAt: null }, data: { closedAt: new Date() } });
  if (asked.count && a.doc.status !== "FINAL") await prisma.writingDoc.update({ where: { id: a.doc.id }, data: { status: "BACK" } });
  await logEvent(a.doc.id, me.id, minutes && !asked.count ? "LOGGED" : "SENT_BACK", minutes ? minutesLabel(minutes) : "no time logged");

  const open = await prisma.writingThread.count({ where: { docId: a.doc.id, resolvedAt: null, OR: [{ authorId: me.id }, { mentorId: me.id }] } });
  const left = (await hoursLeftByMentor(a.doc.studentId, [me.id])).get(me.id)?.left ?? 0;
  const student = await prisma.user.findUnique({ where: { id: a.doc.studentId }, select: { email: true } });
  const mentor = await prisma.user.findUnique({ where: { id: me.id }, select: { name: true } });
  if (student) {
    await sendWritingSentBackEmail(student.email, {
      mentorName: mentor?.name || "Your mentor",
      docTitle: a.doc.title,
      commentCount: `${open} open comment${open === 1 ? "" : "s"}`,
      minutes: minutes ? hoursLabel(minutes) : "no time",
      hoursLeft: hoursLabel(left),
      note,
      docUrl: `${SITE_URL}/dashboard/notebook/${a.doc.id}`,
    }).catch((err) => console.error("Writing sent-back email failed", err));
  }
  await sendLive([a.doc.studentId], "writing", { docId: a.doc.id });
  return NextResponse.json({ ok: true });
}
