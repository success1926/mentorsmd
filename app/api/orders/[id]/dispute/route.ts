import { NextResponse } from "next/server";
import { readBody } from "@/lib/body";
import { prisma } from "@/lib/prisma";
import { sendDisputeOpenedEmail, SITE_URL } from "@/lib/email";
import { createFlag, createFlagsForFindings } from "@/lib/flags";
import { checkText } from "@/lib/moderation";
import { adminEmailsWith } from "@/lib/adminRecipients";
import { requireUser } from "@/lib/session";

// Disputes are buyer-raised, admin-resolved - opening one does NOT
// automatically refund or release anything. It just flags the order and
// notifies every admin account so a human decides (see /api/orders/[id]/refund
// and the release endpoint, which an admin can call on any order regardless
// of who'd normally be allowed to).
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = await requireUser();
  if (me instanceof NextResponse) return me;

  const order = await prisma.order.findUnique({ where: { id: params.id }, include: { gig: true } });
  if (!order) return NextResponse.json({ error: "Order not found" }, { status: 404 });

  if (order.buyerId !== me.id) {
    return NextResponse.json({ error: "Only the student on this order can open a dispute" }, { status: 403 });
  }
  if (!["IN_ESCROW", "COMPLETED"].includes(order.status)) {
    return NextResponse.json({ error: "You can only dispute a pending or just-completed order" }, { status: 400 });
  }

  if (order.disputed) {
    return NextResponse.json({ error: "A dispute is already open on this order" }, { status: 409 });
  }
  // Open until approved (COMPLETED means approved).
  if (!order.kind || order.approvedAt || order.status !== "IN_ESCROW") {
    return NextResponse.json({ error: "This package was already approved" }, { status: 400 });
  }

  const { reason } = await readBody(req);
  if (typeof reason !== "string" || !reason.trim()) {
    return NextResponse.json({ error: "Describe the issue before opening a dispute" }, { status: 400 });
  }
  if (reason.length > 5000) return NextResponse.json({ error: "Please keep it under 5000 characters" }, { status: 400 });

  // Conditional: only flag it if it's still unreleased and not already
  // disputed (stops the cron paying out mid-dispute, and duplicate threads).
  const claim = await prisma.order.updateMany({
    where: { id: params.id, status: "IN_ESCROW", disputed: false, approvedAt: null },
    data: { disputed: true, disputeReason: reason },
  });
  if (claim.count === 0) {
    return NextResponse.json({ error: "This order changed - refresh the page" }, { status: 409 });
  }
  const updated = await prisma.order.findUnique({ where: { id: params.id } });

  // Seed the dispute thread with the buyer's original reason as the
  // first message, so the admin sees it in context immediately rather
  // than only in the small summary card on /admin.
  await prisma.disputeMessage.create({
    data: { body: reason, orderId: params.id, senderId: order.buyerId },
  });

  // Disputes also show in Admin -> Flags (about the mentor). It closes
  // when the admin refunds or releases the order.
  await createFlag({
    kind: "DISPUTE",
    source: "USER",
    severity: 2,
    reason: `Dispute: ${order.packageTitle || order.gig.title}`,
    details: reason,
    subjectUserId: order.sellerId,
    reporterId: order.buyerId,
    orderId: order.id,
    conversationId: order.conversationId,
  });
  // The mentor reads it too. Never blocked: they may be telling us what someone else said.
  const check = checkText(reason);
  const findings = check.blocked ? [{ kind: "LANGUAGE" as const, severity: 2 as const, reason: `${check.blocked.reason} in a dispute`, matches: check.blocked.matches }] : check.findings;
  await createFlagsForFindings(findings, { evidence: reason.slice(0, 2000), subjectUserId: order.buyerId, orderId: order.id, conversationId: order.conversationId, dedupeKey: `dispute:${order.id}` });

  try {
    const admins = (await adminEmailsWith("disputes")).map((email) => ({ email })); // only admins who can open Disputes
    await Promise.all(
      admins.map((admin) =>
        sendDisputeOpenedEmail(admin.email, order.packageTitle || order.gig.title, reason, `${SITE_URL}/orders/${order.id}`)
      )
    );
  } catch (err) {
    console.error("Failed to send dispute notification email:", err);
  }

  return NextResponse.json({ order: updated });
}
