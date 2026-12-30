import { prisma } from "@/lib/prisma";
import { CallEmail, SITE_URL, sendCallReminderEmail, sendIntroCallReminderEmail } from "@/lib/email";
import { NOT_PAUSED_STUDENT } from "@/lib/gate";
import { blockBetween } from "@/lib/blocks";
import { dayInZone, tzOrDefault, zonedToUtc } from "@/lib/tz";

// Call reminders, for both the student and the mentor:
//   - morning-of: 8am in each person's own time zone, on the day of the call
//   - 1 hour before, with the Join link
// Each is sent once (the sent time is stored on the call). Moving a call
// clears them so they're sent again for the new time; cancelled calls are
// skipped. Meant to run every 15 minutes (see /api/cron/call-reminders).
// Not sent to either person while a student under 18 is paused waiting for a
// parent's consent (the call can't be joined then).
// Nor when it can't be joined because either person was removed, deleted or
// is on a safety hold, or one blocked the other.
// Free intro calls (no order) get the same reminders, with their own email.
const MORNING_REMINDER_TIME = "08:00";
const HOUR_REMINDER_MINUTES = 60;
const CAN_JOIN = { removedByAdmin: false, deletedAt: null, safetyHoldAt: null };

export async function runCallReminders(now: Date = new Date()) {
  const results = { morning: 0, hour: 0, skipped: 0, errors: 0 };
  const calls = await prisma.callBooking.findMany({
    where: {
      status: "BOOKED",
      startTime: { gt: now, lt: new Date(now.getTime() + 26 * 3600_000) },
      AND: [
        { OR: [{ order: { status: { in: ["IN_ESCROW", "COMPLETED"] }, buyer: { ...NOT_PAUSED_STUDENT, ...CAN_JOIN }, seller: CAN_JOIN } }, { kind: "INTRO", student: { ...NOT_PAUSED_STUDENT, ...CAN_JOIN }, mentor: CAN_JOIN }] },
        { OR: [{ hourReminderAt: null }, { morningReminderStudentAt: null }, { morningReminderMentorAt: null }] },
      ],
    },
    include: {
      order: {
        include: {
          gig: { select: { title: true } },
          buyer: { select: { name: true, email: true, timeZone: true } },
          seller: { select: { name: true, email: true, timeZone: true } },
        },
      },
      student: { select: { name: true, email: true, timeZone: true } },
      mentor: { select: { name: true, email: true, timeZone: true } },
    },
    orderBy: { startTime: "asc" },
    take: 300,
  });

  for (const b of calls) {
    const o = b.order;
    const student = o ? o.buyer : b.student;
    const mentor = o ? o.seller : b.mentor;
    if (!student || !mentor) continue;
    const ids = o ? [o.buyerId, o.sellerId] : [b.studentId!, b.mentorId!];
    const blocks = await blockBetween(ids[0]!, ids[1]!);
    if (blocks.iBlocked || blocks.theyBlocked) continue;
    const minsToStart = (b.startTime.getTime() - now.getTime()) / 60_000;
    const base = {
      gigTitle: o ? o.packageTitle || o.gig.title : "Free 15-minute intro call",
      start: b.startTime,
      end: b.endTime,
      orderUrl: o ? `${SITE_URL}/orders/${o.id}` : `${SITE_URL}/messages`,
      joinUrl: `${SITE_URL}/calls/${b.id}`,
    };
    const people = [
      { key: "morningReminderStudentAt" as const, me: student, other: mentor },
      { key: "morningReminderMentorAt" as const, me: mentor, other: student },
    ];
    const email = (p: (typeof people)[number]): CallEmail => ({ ...base, timeZone: tzOrDefault(p.me.timeZone), otherName: p.other.name });
    const send = (p: (typeof people)[number], kind: "morning" | "hour") =>
      o ? sendCallReminderEmail(p.me.email, email(p), kind) : sendIntroCallReminderEmail(p.me.email, email(p), kind);

    // 1 hour before.
    if (!b.hourReminderAt && minsToStart <= HOUR_REMINDER_MINUTES) {
      // Claim first, so two overlapping runs can't both send.
      const claim = await prisma.callBooking.updateMany({ where: { id: b.id, hourReminderAt: null, status: "BOOKED" }, data: { hourReminderAt: now } });
      // Skip (but mark) when the call was booked or moved less than an hour
      // before it starts: the booking email just went out.
      const bookedLate = b.scheduledAt && b.scheduledAt.getTime() > b.startTime.getTime() - HOUR_REMINDER_MINUTES * 60_000;
      if (claim.count && bookedLate) results.skipped++;
      else if (claim.count) {
        for (const p of people) {
          try {
            await send(p, "hour");
            results.hour++;
          } catch (err) {
            console.error("Hour reminder failed", b.id, err);
            results.errors++;
          }
        }
      }
    }

    // Morning of, per person.
    for (const p of people) {
      if (b[p.key]) continue;
      const tz = tzOrDefault(p.me.timeZone);
      const callDay = dayInZone(b.startTime, tz);
      const eightAm = zonedToUtc(callDay, MORNING_REMINDER_TIME, tz);
      if (now < eightAm) continue; // not yet
      // Skip (but mark) when it would be pointless: the 1-hour reminder is
      // about to go, or the call was booked/moved after 8am that day.
      const pointless = minsToStart <= HOUR_REMINDER_MINUTES + 30 || (b.scheduledAt && b.scheduledAt > eightAm);
      const claim = await prisma.callBooking.updateMany({ where: { id: b.id, [p.key]: null, status: "BOOKED" }, data: { [p.key]: now } });
      if (!claim.count) continue;
      if (pointless) {
        results.skipped++;
        continue;
      }
      try {
        await send(p, "morning");
        results.morning++;
      } catch (err) {
        console.error("Morning reminder failed", b.id, err);
        // Tried again on the next run (until the 1-hour one takes over).
        await prisma.callBooking.updateMany({ where: { id: b.id, [p.key]: now }, data: { [p.key]: null } }).catch(() => {});
        results.errors++;
      }
    }
  }
  return results;
}
