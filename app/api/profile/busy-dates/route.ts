import { NextResponse } from "next/server";
import { readBody } from "@/lib/body";
import { prisma } from "@/lib/prisma";
import { dueDayOf, isValidBusyRange } from "@/lib/schedule";
import { getSession, sessionUser } from "@/lib/session";
import { addDays, tzOrDefault, zonedToUtc } from "@/lib/tz";

// Mentor-only: busy dates (exams, rotations, travel). The note is private
// to the mentor. "No deadlines" stops students picking a due date in the
// range; "No deadlines and no calls" also blocks call slots.
async function requireMentor() {
  const me = sessionUser(await getSession());
  if (!me || me.role !== "SELLER") return null;
  return me as any;
}

async function list(userId: string) {
  const today = new Date(Date.now() - 24 * 3600_000).toISOString().slice(0, 10);
  return prisma.busyDate.findMany({ where: { userId, endDay: { gte: today } }, orderBy: { startDay: "asc" }, take: 200 });
}

// Active orders whose due date (or booked call) falls inside the range.
async function clashes(userId: string, startDay: string, endDay: string, blocksCalls: boolean) {
  const from = new Date(`${startDay}T00:00:00.000Z`);
  const to = new Date(`${endDay}T23:59:59.999Z`);
  // Calls: whole days in the mentor's own time zone (due dates are UTC days).
  const tz = tzOrDefault((await prisma.user.findUnique({ where: { id: userId }, select: { timeZone: true } }))?.timeZone);
  const startTime = { gte: zonedToUtc(startDay, "00:00", tz), lt: zonedToUtc(addDays(endDay, 1), "00:00", tz) };
  const [orders, calls] = await Promise.all([
    prisma.order.findMany({
      where: { sellerId: userId, status: "IN_ESCROW", dueDate: { gte: from, lte: to } },
      select: { id: true, dueDate: true, gig: { select: { title: true } }, buyer: { select: { name: true } } },
      take: 50,
    }),
    blocksCalls
      ? prisma.callBooking.findMany({
          where: {
            status: "BOOKED",
            startTime,
            OR: [{ order: { sellerId: userId, status: { in: ["IN_ESCROW", "COMPLETED"] } } }, { kind: "INTRO", mentorId: userId }],
          },
          select: { id: true, startTime: true, orderId: true, student: { select: { name: true } }, order: { select: { gig: { select: { title: true } }, buyer: { select: { name: true } } } } },
          take: 50,
        })
      : Promise.resolve([]),
  ]);
  return {
    deadlines: orders.map((o) => ({ orderId: o.id, gigTitle: o.gig.title, studentName: o.buyer.name, dueDay: dueDayOf(o.dueDate!) })),
    calls: calls.map((c) => ({ id: c.id, orderId: c.orderId, gigTitle: c.order?.gig.title ?? "Free intro call", studentName: c.order?.buyer.name ?? c.student?.name ?? "a student", startTime: c.startTime })),
  };
}

export async function GET() {
  const user = await requireMentor();
  if (!user) return NextResponse.json({ error: "Mentor accounts only" }, { status: 403 });
  return NextResponse.json({ busyDates: await list(user.id) });
}

// Body: { startDay, endDay, kind, note }
export async function POST(req: Request) {
  const user = await requireMentor();
  if (!user) return NextResponse.json({ error: "Mentor accounts only" }, { status: 403 });
  const body = await readBody(req);
  if (!isValidBusyRange(body.startDay, body.endDay)) {
    return NextResponse.json({ error: "Pick a start date and an end date on or after it" }, { status: 400 });
  }
  const today = new Date(Date.now() - 24 * 3600_000).toISOString().slice(0, 10);
  if (body.endDay < today) return NextResponse.json({ error: "Those dates are in the past" }, { status: 400 });
  if (body.note !== undefined && body.note !== null && (typeof body.note !== "string" || body.note.length > 200)) {
    return NextResponse.json({ error: "Keep the note under 200 characters" }, { status: 400 });
  }
  const count = await prisma.busyDate.count({ where: { userId: user.id, endDay: { gte: today } } });
  if (count >= 100) return NextResponse.json({ error: "You have a lot of busy dates already. Remove some old ones first." }, { status: 400 });

  const created = await prisma.busyDate.create({
    data: { userId: user.id, startDay: body.startDay, endDay: body.endDay, kind: "NO_DEADLINES_NO_CALLS", note: (body.note || "").trim() || null },
  });

  // Packages have no due dates since the hourly redesign (Oct 2026); calls
  // already booked in the range are shown so the mentor can move them.
  const clash = await clashes(user.id, created.startDay, created.endDay, true);
  return NextResponse.json({ busyDate: created, busyDates: await list(user.id), clashes: clash });
}

// Body: { id }
export async function DELETE(req: Request) {
  const user = await requireMentor();
  if (!user) return NextResponse.json({ error: "Mentor accounts only" }, { status: 403 });
  const { id } = await readBody(req);
  if (typeof id !== "string") return NextResponse.json({ error: "Missing busy date" }, { status: 400 });
  await prisma.busyDate.deleteMany({ where: { id, userId: user.id } });
  return NextResponse.json({ busyDates: await list(user.id) });
}
