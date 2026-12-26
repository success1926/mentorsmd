import { NextResponse } from "next/server";
import { readBody } from "@/lib/body";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { docForUser, logEvent, sendCheck } from "@/lib/writing";
import { SITE_URL, sendWritingReminderEmail } from "@/lib/email";

const DAY = 24 * 3600 * 1000;

// "Send reminder" on an open review request: { mentorId }. At most once a
// day per request (also not in the first day after asking).
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = await requireUser();
  if (me instanceof NextResponse) return me;
  const a = await docForUser(params.id, me);
  if (!a || a.viewer !== "student") return NextResponse.json({ error: "Document not found" }, { status: 404 });
  const b = await readBody(req);
  const r = await prisma.writingRequest.findFirst({
    where: { docId: a.doc.id, mentorId: String(b.mentorId || ""), closedAt: null },
    include: { mentor: { select: { name: true, email: true } } },
  });
  if (!r) return NextResponse.json({ error: "There's no open request to remind them about." }, { status: 400 });
  const last = (r.remindedAt || r.createdAt).getTime();
  if (Date.now() - last < DAY) return NextResponse.json({ error: "You can send a reminder once a day. Try again tomorrow." }, { status: 429 });
  const blocked = await sendCheck(me.id);
  if (blocked) return NextResponse.json({ error: blocked }, { status: 403 });
  const claim = await prisma.writingRequest.updateMany({ where: { id: r.id, remindedAt: r.remindedAt }, data: { remindedAt: new Date() } });
  if (!claim.count) return NextResponse.json({ ok: true });
  const days = Math.max(1, Math.round((Date.now() - r.createdAt.getTime()) / DAY));
  await sendWritingReminderEmail(r.mentor.email, {
    studentName: a.doc.student.name,
    docTitle: a.doc.title,
    askedAgo: days === 1 ? "yesterday" : `${days} days ago`,
    docUrl: `${SITE_URL}/dashboard/writing/${a.doc.id}`,
  }).catch((err) => console.error("Writing reminder email failed", err));
  await logEvent(a.doc.id, me.id, "REMINDED", r.mentor.name);
  return NextResponse.json({ ok: true });
}
