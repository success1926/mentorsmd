// Writing Room: hours left between a student and each mentor (for the
// share list, the mentor's side panel and emails). Server only.
import { prisma } from "@/lib/prisma";
import { hoursSummary } from "@/lib/hours";

// Minutes left on the student's active hours packages with each mentor.
export async function hoursLeftByMentor(studentId: string, mentorIds?: string[]) {
  const orders = await prisma.order.findMany({
    where: { buyerId: studentId, kind: { not: null }, status: "IN_ESCROW", ...(mentorIds ? { sellerId: { in: mentorIds } } : {}) },
    select: {
      sellerId: true,
      minutesPurchased: true,
      packageTitle: true,
      gig: { select: { title: true } },
      hourEntries: { select: { type: true, minutes: true, voidedAt: true, callBookingId: true } },
      callBookings: { select: { id: true, startTime: true, endTime: true, status: true, outcome: true, kind: true } },
    },
  });
  const map = new Map<string, { left: number; purchased: number; packages: string[] }>();
  for (const o of orders) {
    const s = hoursSummary(o);
    const cur = map.get(o.sellerId) || { left: 0, purchased: 0, packages: [] };
    cur.left += s.left;
    cur.purchased += s.purchased;
    cur.packages.push(o.packageTitle || o.gig.title);
    map.set(o.sellerId, cur);
  }
  return map;
}
