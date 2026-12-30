import { NextResponse } from "next/server";
import { readBody } from "@/lib/body";
import { prisma } from "@/lib/prisma";
import { sendReviewReceivedEmail, SITE_URL } from "@/lib/email";
import { requireUser } from "@/lib/session";
import { checkText } from "@/lib/moderation";
import { outsideLinks } from "@/lib/links";
import { aiCheckAndFlag, checkNote } from "@/lib/messageSafety";
import { runAfterResponse } from "@/lib/request";

export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = await requireUser();
  if (me instanceof NextResponse) return me;

  const order = await prisma.order.findUnique({
    where: { id: params.id },
    include: { seller: true, gig: true, review: true },
  });
  if (!order) return NextResponse.json({ error: "Order not found" }, { status: 404 });

  const userId = me.id;
  if (order.buyerId !== userId) {
    return NextResponse.json({ error: "Only the student on this order can review it" }, { status: 403 });
  }
  // Packages can be reviewed once approved (paid to the mentor monthly).
  if (!order.kind || !order.approvedAt) {
    return NextResponse.json({ error: "You can only review an order after payment is released" }, { status: 400 });
  }
  if (order.review) {
    return NextResponse.json({ error: "This order already has a review" }, { status: 409 });
  }

  const { rating, comment } = await readBody(req);
  const ratingNum = Number(rating);
  if (!Number.isInteger(ratingNum) || ratingNum < 1 || ratingNum > 5) {
    return NextResponse.json({ error: "Rating must be between 1 and 5" }, { status: 400 });
  }

  // The comment is public on the mentor's profile: no contact details, links
  // or going around the site. The rest is checked like any other note.
  const words = typeof comment === "string" && comment.trim() ? comment.trim().slice(0, 2000) : null;
  const found = words ? [...outsideLinks(words), ...checkText(words).findings.filter((f) => f.kind === "OFF_SITE").flatMap((f) => f.matches)] : [];
  if (found.length) {
    return NextResponse.json({ error: `Reviews are public, so please leave out contact details, links, other apps and paying outside MentorsMD. Take out "${found[0]}" and send it again.` }, { status: 400 });
  }
  const check = words ? await checkNote(userId, words, order.conversationId) : null;
  if (check && "error" in check) return NextResponse.json({ error: check.error }, { status: 400 });

  // One review per order; a second submit (another tab) gets the 409.
  const review = await prisma.review
    .create({
      data: {
        rating: ratingNum,
        comment: words,
        orderId: order.id,
        buyerId: userId,
        sellerId: order.sellerId,
      },
    })
    .catch((err) => {
      if (err?.code === "P2002") return null;
      throw err;
    });
  if (!review) return NextResponse.json({ error: "This order already has a review" }, { status: 409 });
  if (check && "flag" in check) await check.flag(review.id);
  if (words) runAfterResponse(() => aiCheckAndFlag(words, "message", { subjectUserId: userId, conversationId: order.conversationId, refId: review.id }));

  try {
    await sendReviewReceivedEmail(order.seller.email, ratingNum, order.packageTitle || order.gig.title, `${SITE_URL}/mentors/${order.sellerId}`);
  } catch (err) {
    console.error("Failed to send review notification email:", err);
  }

  return NextResponse.json({ review });
}
