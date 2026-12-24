import { NextResponse } from "next/server";
// Demo accounts are left out (lib/demo.ts).
import { realOnly as prisma } from "@/lib/realOnly";
import { currentAdmin } from "@/lib/adminTeam";
import { docSummary, summaryInclude } from "@/lib/writing";

export const dynamic = "force-dynamic";

// Admin -> Student writing (read-only): every student's documents, the
// latest History across all of them, and writing time mentors logged.
export async function GET() {
  const admin = await currentAdmin("writing");
  if (!admin) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  const [docs, events, hours] = await Promise.all([
    prisma.writingDoc.findMany({
      where: { deletedAt: null },
      orderBy: { updatedAt: "desc" },
      take: 1000,
      include: { ...summaryInclude, student: { select: { id: true, name: true, minorStatus: true } } },
    }),
    prisma.writingEvent.findMany({
      orderBy: { createdAt: "desc" },
      take: 500,
      include: { actor: { select: { name: true, role: true } }, doc: { select: { id: true, title: true, student: { select: { name: true } } } } },
    }),
    prisma.hourEntry.findMany({
      where: { writingDocId: { not: null } },
      orderBy: { createdAt: "desc" },
      take: 500,
      select: {
        id: true, minutes: true, createdAt: true, note: true, voidedAt: true, orderId: true,
        loggedBy: { select: { name: true } },
        writingDoc: { select: { id: true, title: true, student: { select: { name: true } } } },
      },
    }),
  ]);
  return NextResponse.json({
    docs: docs.map((d) => ({ ...docSummary(d), minor: !!d.student.minorStatus })),
    events: events.map((e) => ({ id: e.id, createdAt: e.createdAt, action: e.action, detail: e.detail, actor: e.actor, doc: { id: e.doc.id, title: e.doc.title, studentName: e.doc.student.name } })),
    hours: hours.map((h) => ({ id: h.id, minutes: h.minutes, createdAt: h.createdAt, note: h.note, voided: !!h.voidedAt, orderId: h.orderId, mentorName: h.loggedBy?.name || "", doc: h.writingDoc ? { id: h.writingDoc.id, title: h.writingDoc.title, studentName: h.writingDoc.student.name } : null })),
  });
}
