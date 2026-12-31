import { NextResponse } from "next/server";
import { readBody } from "@/lib/body";
import { prisma } from "@/lib/prisma";
import { createFlag } from "@/lib/flags";
import { REVIEW_REPORT_PREFIX, reportReason } from "@/lib/reportReasons";
import { RATE_LIMITS, rateLimit, tooMany } from "@/lib/rateLimit";
import { getSession, sessionUser } from "@/lib/session";

const NOT_SAVED = "Your report didn't go through. Please try again.";

// Report a student or mentor (from a conversation, a profile or a package
// page). Goes to Admin -> Flags. Optionally blocks them at the same time
// (which also stops new calls on their packages, lib/callBooking.ts).
//   { subjectUserId, reason, details?, conversationId?, messageId?, orderId?, block? }
// or a review on a mentor's profile (website and phone app); we look up who wrote it:
//   { reviewId, reason, details? }
export async function POST(req: Request) {
  const me = sessionUser(await getSession());
  if (!me) return NextResponse.json({ error: "Log in to report someone" }, { status: 401 });
  const userId = me.id as string;

  const limit = await rateLimit(RATE_LIMITS.reportsPerHour, userId);
  if (!limit.ok) return tooMany(limit.retryAfterSec, "You've sent a lot of reports. Please try again later, or contact us.");

  const body = await readBody(req);
  const reason = reportReason(body.reason);
  if (!reason) return NextResponse.json({ error: "Pick a reason" }, { status: 400 });
  const details = typeof body.details === "string" ? body.details.trim().slice(0, 2000) : "";
  if (reason.value === "OTHER" && details.length < 5) return NextResponse.json({ error: "Tell us briefly what happened" }, { status: 400 });

  if (typeof body.reviewId === "string") {
    const review = await prisma.review.findUnique({ where: { id: body.reviewId }, select: { id: true, comment: true, rating: true, buyerId: true, orderId: true, removedAt: true } });
    if (!review || review.removedAt || review.buyerId === userId) return NextResponse.json({ error: "Review not found" }, { status: 404 });
    const flag = await createFlag({
      kind: "REPORT",
      source: "USER",
      severity: reason.severity,
      reason: `${REVIEW_REPORT_PREFIX}${reason.label}`,
      details: details || null,
      evidence: `${review.rating}-star review: ${review.comment || "(no comment)"}`,
      subjectUserId: review.buyerId,
      reporterId: userId,
      conversationId: null,
      messageId: null,
      orderId: review.orderId,
    });
    if (!flag) return NextResponse.json({ error: NOT_SAVED }, { status: 500 });
    return NextResponse.json({ ok: true });
  }

  if (typeof body.subjectUserId !== "string" || body.subjectUserId === userId) return NextResponse.json({ error: "Person not found" }, { status: 404 });

  const subject = await prisma.user.findUnique({ where: { id: body.subjectUserId }, select: { id: true, role: true, name: true } });
  if (!subject || subject.role === "ADMIN") return NextResponse.json({ error: "Person not found" }, { status: 404 });

  // The conversation (if given) must be between these two people. A
  // student can report any mentor's profile; anyone else needs a
  // conversation with the person.
  let conversationId: string | null = null;
  if (typeof body.conversationId === "string") {
    const c = await prisma.conversation.findUnique({ where: { id: body.conversationId }, select: { id: true, buyerId: true, sellerId: true } });
    const pair = c && [c.buyerId, c.sellerId];
    if (!pair || !pair.includes(userId) || !pair.includes(subject.id)) return NextResponse.json({ error: "Conversation not found" }, { status: 404 });
    conversationId = c!.id;
  } else {
    const c = await prisma.conversation.findFirst({
      where: { OR: [{ buyerId: userId, sellerId: subject.id }, { buyerId: subject.id, sellerId: userId }] },
      select: { id: true },
    });
    conversationId = c?.id ?? null;
    // A shared package (checked below) counts too.
    if (!conversationId && subject.role !== "SELLER" && typeof body.orderId !== "string") return NextResponse.json({ error: "You can only report people you've talked to" }, { status: 403 });
  }

  // A package (from its page): must be between these two people.
  let orderId: string | null = null;
  if (typeof body.orderId === "string") {
    const o = await prisma.order.findUnique({ where: { id: body.orderId }, select: { id: true, buyerId: true, sellerId: true, conversationId: true } });
    const pair = o && [o.buyerId, o.sellerId];
    if (!pair || !pair.includes(userId) || !pair.includes(subject.id)) return NextResponse.json({ error: "Package not found" }, { status: 404 });
    orderId = o!.id;
    conversationId = conversationId ?? o!.conversationId;
  }

  // A specific message, quoted as evidence.
  let evidence: string | null = null;
  let messageId: string | null = null;
  if (typeof body.messageId === "string" && conversationId) {
    const m = await prisma.message.findFirst({ where: { id: body.messageId, conversationId, senderId: subject.id }, select: { id: true, body: true, attachmentName: true } });
    if (m) {
      messageId = m.id;
      evidence = [m.body, m.attachmentName ? `[file: ${m.attachmentName}]` : ""].filter(Boolean).join("\n");
    }
  }

  const flag = await createFlag({
    kind: "REPORT",
    source: "USER",
    severity: reason.severity,
    reason: `Reported: ${reason.label}`,
    details: details || null,
    evidence,
    subjectUserId: subject.id,
    reporterId: userId,
    conversationId,
    messageId,
    orderId,
  });

  if (body.block === true) {
    await prisma.block.upsert({
      where: { blockerId_blockedId: { blockerId: userId, blockedId: subject.id } },
      update: {},
      create: { blockerId: userId, blockedId: subject.id },
    });
  }

  // After the block, so that still happens when saving the report fails.
  if (!flag) return NextResponse.json({ error: NOT_SAVED }, { status: 500 });
  return NextResponse.json({ ok: true });
}
