import { NextResponse } from "next/server";
import { currentAdmin } from "@/lib/adminTeam";
// Demo accounts are left out (lib/demo.ts).
import { realOnly as prisma } from "@/lib/realOnly";
import { REVIEW_REPORT_PREFIX } from "@/lib/reportReasons";

// Admin -> Flags: one queue for reports, disputes and automatic flags.
//   ?view=open (default)  open flags, most severe first, then newest
//   ?view=closed          the last 150 handled flags
// Both answer counts: open, high (severity 3), and handled (all of them).
export async function GET(req: Request) {
  const admin = await currentAdmin("flags");
  if (!admin) {
    return NextResponse.json({ error: "Admin access required" }, { status: 403 });
  }
  const closed = new URL(req.url).searchParams.get("view") === "closed";

  const flags = await prisma.flag.findMany({
    where: closed ? { status: { not: "OPEN" } } : { status: "OPEN" },
    orderBy: closed ? [{ resolvedAt: "desc" }] : [{ severity: "desc" }, { createdAt: "desc" }],
    take: closed ? 150 : 300,
    include: {
      subject: { select: { id: true, name: true, email: true, role: true, profileStatus: true, safetyHoldAt: true, removedByAdmin: true } },
      reporter: { select: { id: true, name: true, role: true } },
      resolvedBy: { select: { name: true } },
    },
  });

  // Order details for disputes and delivery flags.
  const orderIds = Array.from(new Set(flags.map((f) => f.orderId).filter((id): id is string => !!id)));
  const orders = orderIds.length
    ? await prisma.order.findMany({
        where: { id: { in: orderIds } },
        select: { id: true, status: true, disputed: true, disputeResolvedAt: true, amount: true, gig: { select: { title: true } } },
      })
    : [];
  const byOrder = new Map(orders.map((o) => [o.id, o]));

  // Reported reviews: the review itself, for Remove Review and Put Back.
  const reviewOrders = flags.filter((f) => f.orderId && f.reason.startsWith(REVIEW_REPORT_PREFIX)).map((f) => f.orderId!);
  const reviews = reviewOrders.length
    ? await prisma.review.findMany({ where: { orderId: { in: reviewOrders } }, select: { id: true, orderId: true, removedAt: true, buyer: { select: { name: true } } } })
    : [];
  const reviewFor = (f: (typeof flags)[number]) => (f.reason.startsWith(REVIEW_REPORT_PREFIX) && reviews.find((r) => r.orderId === f.orderId)) || null;

  const [openCount, highCount, handledCount] = await Promise.all([
    prisma.flag.count({ where: { status: "OPEN" } }),
    prisma.flag.count({ where: { status: "OPEN", severity: { gte: 3 } } }),
    prisma.flag.count({ where: { status: { not: "OPEN" } } }),
  ]);

  return NextResponse.json({
    flags: flags.map((f) => ({ ...f, order: f.orderId ? byOrder.get(f.orderId) ?? null : null, review: reviewFor(f) })),
    counts: { open: openCount, high: highCount, handled: handledCount },
    // Every handled flag, not just the 150 listed.
    handledCount,
  });
}
