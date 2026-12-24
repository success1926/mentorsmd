import { NextResponse } from "next/server";
import { currentAdmin } from "@/lib/adminTeam";
// Demo accounts are left out (lib/demo.ts).
import { realOnly as prisma } from "@/lib/realOnly";
import { hoursSummary } from "@/lib/hours";
import { refundableCents } from "@/lib/creditAdmin";
import { CONSENT_GONE_STUDENT } from "@/lib/gate";

export const dynamic = "force-dynamic";

// Both lists for the admin page: disputes still waiting on a decision,
// and recently resolved ones (refunded, refunded as credit, or released /
// approved for the mentor).
export async function GET() {
  const admin = await currentAdmin("disputes");
  if (!admin) {
    return NextResponse.json({ error: "Admin access required" }, { status: 403 });
  }

  const include = {
    gig: { select: { id: true, title: true } },
    buyer: { select: { name: true, email: true } },
    seller: { select: { name: true, email: true } },
    // Everything the mentor delivered, so the admin can judge the work.
    deliveries: { orderBy: { number: "asc" as const } },
    // Hours packages: the hours log, paid top-ups and any credit refunded.
    hourEntries: { select: { type: true, minutes: true, voidedAt: true, callBookingId: true, payoutId: true } },
    callBookings: { select: { id: true, startTime: true, endTime: true, status: true, outcome: true, kind: true } },
    topUps: { where: { status: "PAID" }, select: { amountCents: true, creditAppliedCents: true, minutes: true } },
    creditEntries: { where: { reason: "DISPUTE_REFUND" }, select: { amountCents: true } },
  };

  // consent: active packages of students whose parent or guardian said no or
  // withdrew consent. No dispute, but the team can settle them here too.
  const [open, resolved, consent] = await Promise.all([
    prisma.order.findMany({
      where: { disputed: true, disputeResolvedAt: null, kind: { not: null }, status: { in: ["IN_ESCROW", "COMPLETED"] } },
      include,
      orderBy: { createdAt: "desc" },
    }),
    prisma.order.findMany({
      where: {
        OR: [
          { disputed: true, disputeResolvedAt: { not: null } },
          { disputed: true, status: { in: ["RELEASED", "REFUNDED"] } },
          { disputeResolution: "CREDIT", disputeResolvedAt: { not: null } },
        ],
      },
      include,
      orderBy: [{ disputeResolvedAt: "desc" }, { createdAt: "desc" }],
      take: 100,
    }),
    prisma.order.findMany({
      where: { disputed: false, kind: { not: null }, status: "IN_ESCROW", buyer: CONSENT_GONE_STUDENT },
      include,
      orderBy: { createdAt: "desc" },
    }),
  ]);

  const shape = (o: (typeof open)[number]) => {
    const h = hoursSummary(o);
    const topUpCents = o.topUps.reduce((s, t) => s + t.amountCents, 0);
    return {
      ...o,
      title: o.packageTitle || o.gig.title,
      paidCents: o.amount + topUpCents,
      topUpCents,
      creditUsedCents: o.creditAppliedCents + o.topUps.reduce((s, t) => s + t.creditAppliedCents, 0),
      refundedCreditCents: o.creditEntries.reduce((s, c) => s + c.amountCents, 0),
      refundableCents: refundableCents(o),
      hours: { purchased: h.purchased, used: h.used, left: h.left, paidMinutes: o.hourEntries.filter((e) => !e.voidedAt && e.payoutId).reduce((s, e) => s + e.minutes, 0) },
    };
  };

  // `orders` kept for anything still reading the old shape.
  const openShaped = [
    ...open.map(shape),
    ...consent.map((o) => ({ ...shape(o), consentWithdrawn: true, disputeReason: "This student is paused: a parent or guardian said no or withdrew consent, or was changed and the new one hasn't answered yet. No dispute was opened." })),
  ];
  return NextResponse.json({ orders: openShaped, open: openShaped, resolved: resolved.map(shape) });
}
