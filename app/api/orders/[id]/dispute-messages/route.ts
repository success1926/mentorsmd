import { NextResponse } from "next/server";
import { readBody } from "@/lib/body";
import { adminCan, adminIdsWith } from "@/lib/adminTeam";
import { prisma } from "@/lib/prisma";
import { sendLive } from "@/lib/realtime";
import { sendDisputeMessageEmail, SITE_URL } from "@/lib/email";
import { LIMITS } from "@/lib/validate";
import { adminEmailsWith } from "@/lib/adminRecipients";
import { requireUser } from "@/lib/session";

async function getAuthorizedOrder(orderId: string, userId: string, role: string) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: { buyer: { select: { email: true } }, seller: { select: { email: true } }, gig: { select: { title: true } } },
  });
  if (!order) return null;
  const isParticipant = order.buyerId === userId || order.sellerId === userId;
  // Admins need the Disputes permission (lib/adminPermissions.ts).
  if (!isParticipant && !(role === "ADMIN" && (await adminCan("disputes")))) return null;
  return order;
}

export async function GET(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = await requireUser();
  if (me instanceof NextResponse) return me;

  const order = await getAuthorizedOrder(params.id, me.id, me.role);
  if (!order) return NextResponse.json({ error: "Order not found" }, { status: 404 });

  const messages = await prisma.disputeMessage.findMany({
    where: { orderId: params.id },
    orderBy: { createdAt: "asc" },
    include: { sender: { select: { id: true, name: true, role: true } } },
  });

  return NextResponse.json({ messages });
}

// Anyone can post here as long as the order actually has an open dispute
// - this isn't a general-purpose chat, it exists specifically because
// /api/orders/[id]/dispute was called. Notifies whoever didn't just post:
// admin posts -> buyer and seller are emailed; buyer or seller posts ->
// every admin is emailed.
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = await requireUser();
  if (me instanceof NextResponse) return me;

  const userId = me.id;
  const role = me.role;

  const order = await getAuthorizedOrder(params.id, userId, role);
  if (!order) return NextResponse.json({ error: "Order not found" }, { status: 404 });
  if (!order.disputed) {
    return NextResponse.json({ error: "This order doesn't have an open dispute" }, { status: 400 });
  }

  if (order.disputeResolvedAt) return NextResponse.json({ error: "This dispute is closed" }, { status: 400 });

  const { body } = await readBody(req);
  if (typeof body !== "string" || !body.trim()) return NextResponse.json({ error: "Message can't be empty" }, { status: 400 });
  if (body.length > LIMITS.messageBody) {
    return NextResponse.json({ error: `Message is too long (${LIMITS.messageBody} characters max)` }, { status: 400 });
  }

  const message = await prisma.disputeMessage.create({
    data: { body, orderId: params.id, senderId: userId },
    include: { sender: { select: { id: true, name: true, role: true } } },
  });

  // Live update for the student, the mentor and every admin who handles
  // disputes. Never throws.
  await sendLive([order.buyerId, order.sellerId, ...(await adminIdsWith("disputes").catch(() => []))], "dispute-message", {
    orderId: params.id,
    message,
  });

  try {
    const senderName = message.sender.name;
    const title = order.packageTitle || order.gig.title;
    if (role === "ADMIN") {
      await Promise.all([
        sendDisputeMessageEmail(order.buyer.email, senderName, title, body, `${SITE_URL}/orders/${order.id}`),
        sendDisputeMessageEmail(order.seller.email, senderName, title, body, `${SITE_URL}/orders/${order.id}`),
      ]);
    } else {
      const admins = (await adminEmailsWith("disputes")).map((email) => ({ email })); // only admins who can open Disputes
      await Promise.all(
        admins.map((admin) =>
          sendDisputeMessageEmail(admin.email, senderName, title, body, `${SITE_URL}/orders/${order.id}`)
        )
      );
    }
  } catch (err) {
    console.error("Failed to send dispute-message email:", err);
  }

  return NextResponse.json({ message });
}
