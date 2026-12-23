// Money a student paid that has to go back to them: hours paid for after the
// package closed, or a checkout paid after it was cancelled. Until it's
// settled the full amount is held in Stripe, so it isn't sent to MentorsMD's
// bank with the monthly share (lib/sharePayouts.ts). The team refunds it, then
// presses "Mark as Settled" in Admin -> Orders & payouts; a full card refund
// made in Stripe settles it by itself (lib/chargebacks.ts). Server only.
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { logAdminAction } from "@/lib/adminLog";
import { money } from "@/lib/options";

type Tx = Prisma.TransactionClient;
type Owed = { key: string; amountCents: number; reason: string; orderId: string; studentId: string; stripeRef?: string | null };

// Once per purchase, however many times Stripe sends the event.
export async function owedToStudent(o: Owed, tx: Tx | typeof prisma = prisma) {
  if (o.amountCents <= 0) return;
  await tx.owedRefund.createMany({ data: [o], skipDuplicates: true });
}

export async function owedCents() {
  const sum = await prisma.owedRefund.aggregate({ where: { settledAt: null }, _sum: { amountCents: true } });
  return sum._sum.amountCents || 0;
}

export async function openOwedRefunds() {
  const rows = await prisma.owedRefund.findMany({ where: { settledAt: null }, orderBy: { createdAt: "asc" }, select: { id: true, amountCents: true, reason: true, orderId: true, studentId: true, createdAt: true } });
  if (!rows.length) return [];
  const students = await prisma.user.findMany({ where: { id: { in: rows.map((r) => r.studentId) } }, select: { id: true, name: true } });
  return rows.map(({ studentId, ...r }) => ({ ...r, studentName: students.find((s) => s.id === studentId)?.name || "Student" }));
}

// "Mark as Settled". False when it was already settled (or doesn't exist).
export async function settleOwedRefund(id: string, adminId: string) {
  const res = await prisma.owedRefund.updateMany({ where: { id, settledAt: null }, data: { settledAt: new Date(), settledById: adminId } });
  if (!res.count) return false;
  const o = await prisma.owedRefund.findUniqueOrThrow({ where: { id } });
  await logAdminAction({ adminId, action: "OWED_REFUND_SETTLED", summary: `Marked ${money(o.amountCents)} owed back to a student as settled (order ${o.orderId})`, targetType: "ORDER", targetId: o.orderId, targetUserId: o.studentId });
  return true;
}

// Stripe says a card payment was refunded: settled if all of it went back.
export async function settleFromStripe(stripeRefs: string[], refundedCents: number) {
  await prisma.owedRefund.updateMany({ where: { stripeRef: { in: stripeRefs }, settledAt: null, amountCents: { lte: refundedCents } }, data: { settledAt: new Date() } });
}
