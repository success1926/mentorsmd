import { NextResponse } from "next/server";
import { readBody } from "@/lib/body";
import { prisma } from "@/lib/prisma";
import { sendLive } from "@/lib/realtime";
import { isOurPath } from "@/lib/storage";
import { sendNewMessageEmail, SITE_URL } from "@/lib/email";
import { LIMITS } from "@/lib/validate";
import { markRead } from "@/lib/unread";
import { RATE_LIMITS, rateLimit, tooMany } from "@/lib/rateLimit";
import { isEmailConfirmed } from "@/lib/emailVerification";
import { blockBetween } from "@/lib/blocks";
import { aiCheckAndFlag, checkOutgoingMessage, flagSavedMessage, senderBlockReason } from "@/lib/messageSafety";
import { runAfterResponse } from "@/lib/request";
import { gateBlockReason, minorPausedFor } from "@/lib/gate";
import { requireUser } from "@/lib/session";

// Most recent N messages returned when a thread opens. Keeps long-running
// threads fast; older history can be paged in with ?before=<messageId>.
const PAGE_SIZE = 200;

// Don't email someone about every single message in a back-and-forth -
// one email per conversation per window is enough to get them back to
// the site. (Also keeps you well inside Resend's daily sending limits.)
const EMAIL_THROTTLE_MINUTES = 15;

async function assertParticipant(conversationId: string, userId: string) {
  const convo = await prisma.conversation.findUnique({
    where: { id: conversationId },
    include: { buyer: { select: { email: true, name: true } }, seller: { select: { email: true, name: true } } },
  });
  if (!convo) return null;
  if (convo.buyerId !== userId && convo.sellerId !== userId) return null;
  return convo;
}

// Still useful for loading history when a thread first opens, even though
// new messages after that arrive instantly over Supabase Realtime.
export async function GET(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = await requireUser();
  if (me instanceof NextResponse) return me;

  const convo = await assertParticipant(params.id, me.id);
  if (!convo) return NextResponse.json({ error: "Conversation not found" }, { status: 404 });

  const url = new URL(req.url);
  const before = url.searchParams.get("before");
  // ?orderId=: only that package's messages (its page shows its own thread).
  const orderId = url.searchParams.get("orderId");

  // Opening the thread (first page) marks it read for this person.
  if (!before) await markRead(convo, me.id, orderId);
  const beforeMsg = before ? await prisma.message.findUnique({ where: { id: before }, select: { createdAt: true } }) : null;

  // Newest PAGE_SIZE, then flipped back to oldest-first for display.
  const latest = await prisma.message.findMany({
    where: { conversationId: params.id, ...(orderId ? { orderId } : {}), ...(beforeMsg ? { createdAt: { lt: beforeMsg.createdAt } } : {}) },
    orderBy: { createdAt: "desc" },
    take: PAGE_SIZE,
    include: { sender: { select: { id: true, name: true, role: true } } },
  });

  return NextResponse.json({ messages: latest.reverse(), hasMore: latest.length === PAGE_SIZE });
}

export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = await requireUser();
  if (me instanceof NextResponse) return me;

  const convo = await assertParticipant(params.id, me.id);
  if (!convo) return NextResponse.json({ error: "Conversation not found" }, { status: 404 });

  const payload = await readBody(req);
  const { body, attachmentUrl, attachmentName } = payload;
  const text = typeof body === "string" ? body : "";
  if (!text.trim() && !attachmentUrl) {
    return NextResponse.json({ error: "Message can't be empty" }, { status: 400 });
  }
  if (text.length > LIMITS.messageBody) {
    return NextResponse.json({ error: `Message is too long (${LIMITS.messageBody} characters max)` }, { status: 400 });
  }
  const senderId = me.id;
  // Attachments must be files this person uploaded through /api/upload
  // (a private storage path, lib/storage.ts). Without this, a message's
  // "attachment" could point anywhere, or at someone else's file.
  if (attachmentUrl && !isOurPath(attachmentUrl, "attachments", senderId)) {
    return NextResponse.json({ error: "Invalid attachment" }, { status: 400 });
  }

  // Sent from a package's page: tagged with that package (its own thread
  // and shared files). It has to be a package between these two people.
  let orderId: string | null = null;
  if (typeof payload.orderId === "string" && payload.orderId) {
    const order = await prisma.order.findUnique({ where: { id: payload.orderId }, select: { buyerId: true, sellerId: true } });
    if (!order || order.buyerId !== convo.buyerId || order.sellerId !== convo.sellerId) {
      return NextResponse.json({ error: "Package not found" }, { status: 400 });
    }
    orderId = payload.orderId;
  }

  const sender = await prisma.user.findUnique({
    where: { id: senderId },
    select: { id: true, role: true, createdAt: true, emailVerified: true, safetyHoldAt: true },
  });
  if (!sender) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const held = await senderBlockReason(sender);
  if (held) return NextResponse.json({ error: held, code: "ON_HOLD" }, { status: 403 });

  // Date of birth, updated legal documents, parental consent (Phase 5).
  if (sender.role === "BUYER" || sender.role === "SELLER") {
    const gate = await gateBlockReason(senderId);
    if (gate) return NextResponse.json({ error: gate, code: "ACCOUNT_GATE" }, { status: 403 });
  }

  const otherId = convo.buyerId === senderId ? convo.sellerId : convo.buyerId;
  // A student under 18 without a parent's consent can't be messaged.
  if (otherId === convo.buyerId) {
    const paused = await minorPausedFor(convo.buyerId);
    if (paused) return NextResponse.json({ error: paused, code: "ACCOUNT_GATE" }, { status: 403 });
  }
  const blocks = await blockBetween(senderId, otherId);
  if (blocks.iBlocked) return NextResponse.json({ error: "You blocked this person. Unblock them to send a message.", code: "BLOCKED_USER" }, { status: 403 });
  if (blocks.theyBlocked) return NextResponse.json({ error: "You can't message this person.", code: "BLOCKED_USER" }, { status: 403 });
  // The other person deleted their account (lib/accountDeletion.ts).
  const other = await prisma.user.findUnique({ where: { id: otherId }, select: { deletedAt: true, removedByAdmin: true } });
  if (!other || other.deletedAt) return NextResponse.json({ error: "This person deleted their account, so they can't get messages.", code: "ACCOUNT_DELETED" }, { status: 403 });
  if (other.removedByAdmin) return NextResponse.json({ error: "This person is no longer on MentorsMD, so they can't get messages. Contact us if you need help with a package.", code: "ACCOUNT_REMOVED" }, { status: 403 });

  for (const limit of [RATE_LIMITS.messagesPerMinute, RATE_LIMITS.messagesPerDay]) {
    const r = await rateLimit(limit, senderId);
    if (!r.ok) return tooMany(r.retryAfterSec, "You're sending messages too quickly. Please wait a moment and try again.");
  }

  // Students confirm their email before their first message.
  if (!(await isEmailConfirmed(sender))) {
    return NextResponse.json(
      { error: "Please confirm your email before messaging mentors. We sent you a link when you signed up.", code: "EMAIL_UNVERIFIED" },
      { status: 403 }
    );
  }

  const cleanName = attachmentUrl && typeof attachmentName === "string" ? attachmentName.slice(0, 200) : null;
  const verdict = await checkOutgoingMessage({
    text,
    attachmentName: cleanName,
    sender,
    conversationId: params.id,
    acknowledgedWarnings: payload.acknowledgeWarnings === true,
  });
  if ("error" in verdict) {
    return NextResponse.json({ error: verdict.error, code: verdict.code, warnings: verdict.warnings }, { status: verdict.status });
  }

  const message = await prisma.message.create({
    data: {
      body: text,
      attachmentUrl: attachmentUrl || null,
      attachmentName: cleanName,
      conversationId: params.id,
      senderId,
      orderId,
    },
    include: { sender: { select: { id: true, name: true, role: true } } },
  });

  // Flags for an admin (never shown to the other person).
  await flagSavedMessage("findings" in verdict ? verdict.findings : [], { id: message.id, body: text, attachmentName: cleanName, senderId, conversationId: params.id });
  // Optional AI check, after the response so sending isn't slowed down.
  if (text.trim()) {
    runAfterResponse(() => aiCheckAndFlag(text, "message", { subjectUserId: senderId, conversationId: params.id, messageId: message.id }));
  }

  // One more unread message for the other person.
  await prisma.conversation.update({
    where: { id: params.id },
    data: convo.buyerId === senderId ? { sellerUnread: { increment: 1 } } : { buyerUnread: { increment: 1 } },
  });

  // Instant delivery for whoever's on the site right now (both people, so
  // the sender's other tabs update too). Never throws: the message is
  // already saved.
  await sendLive([convo.buyerId, convo.sellerId], "message", { conversationId: params.id, message });

  // Email the OTHER person, throttled per conversation.
  const recipientIsSeller = convo.buyerId === senderId;
  const lastNotified = recipientIsSeller ? convo.sellerNotifiedAt : convo.buyerNotifiedAt;
  const throttleCutoff = new Date(Date.now() - EMAIL_THROTTLE_MINUTES * 60 * 1000);
  if (!lastNotified || lastNotified < throttleCutoff) {
    try {
      const recipient = recipientIsSeller ? convo.seller : convo.buyer;
      const senderName = message.sender.name;
      await sendNewMessageEmail(
        recipient.email,
        senderName,
        text || `${senderName} sent an attachment`,
        orderId ? `${SITE_URL}/orders/${orderId}` : `${SITE_URL}/messages/${convo.id}`
      );
      await prisma.conversation.update({
        where: { id: convo.id },
        data: recipientIsSeller ? { sellerNotifiedAt: new Date() } : { buyerNotifiedAt: new Date() },
      });
    } catch (err) {
      console.error("Failed to send new-message email:", err);
    }
  }

  return NextResponse.json({ message });
}
