import { NextResponse } from "next/server";
import { readBody } from "@/lib/body";
import { prisma } from "@/lib/prisma";
import { parseDate } from "@/lib/validate";
import { CallError, bookCall, orderForCallsInclude } from "@/lib/callBooking";
import { CheckoutError, startPayPerCallCheckout } from "@/lib/hourCheckout";
import { isBlockMinutes } from "@/lib/hours";
import { recordOnsiteRules, requestMeta } from "@/lib/legal";
import { CHECKOUT_TICK_MISSING } from "@/lib/onsiteRules";
import { RATE_LIMITS, rateLimit, tooMany } from "@/lib/rateLimit";
import { getSession, sessionUser } from "@/lib/session";

// "Book a call" with a mentor: { startTime, minutes: 30 | 60, orderId? }.
//   orderId: book it from that package's hours (no payment).
//   no orderId (and rules: true, lib/onsiteRules.ts): a pay-per-call order at the mentor's hourly rate; answers
//   { url } (Stripe Checkout, or the paid package when credit covered it),
//   and the call is booked when the payment clears.
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = sessionUser(await getSession());
  if (!me || me.role !== "BUYER") {
    return NextResponse.json({ error: "Only student accounts can book a call" }, { status: 403 });
  }
  const studentId = me.id;
  const r = await rateLimit(RATE_LIMITS.messagesPerMinute, `book:${studentId}`);
  if (!r.ok) return tooMany(r.retryAfterSec, "Please wait a moment and try again.");
  const body = await readBody(req);
  const start = parseDate(body.startTime, { maxDaysAhead: 120 });
  if (!start) return NextResponse.json({ error: "Pick a time" }, { status: 400 });
  const minutes = Number(body.minutes);
  if (!isBlockMinutes(minutes)) return NextResponse.json({ error: "Pick a 30- or 60-minute call" }, { status: 400 });
  try {
    if (typeof body.orderId === "string") {
      const order = await prisma.order.findUnique({ where: { id: body.orderId }, include: orderForCallsInclude });
      if (!order || order.buyerId !== studentId || order.sellerId !== params.id || !order.kind) {
        return NextResponse.json({ error: "Package not found" }, { status: 404 });
      }
      const booking = await bookCall(order, start, { id: studentId, isMentor: false }, minutes);
      return NextResponse.json({ booking: { id: booking.id, startTime: booking.startTime, endTime: booking.endTime }, orderId: order.id });
    }
    if (body.rules !== true) return NextResponse.json({ error: CHECKOUT_TICK_MISSING, code: "RULES" }, { status: 400 });
    await recordOnsiteRules({ id: studentId, email: me.email }, "CHECKOUT", requestMeta(req)).catch((err) => console.error("Couldn't record the on-site rules:", err));
    const { url, orderId } = await startPayPerCallCheckout({ id: studentId, email: me.email }, params.id, start, minutes);
    return NextResponse.json({ url, orderId });
  } catch (err) {
    if (err instanceof CallError || err instanceof CheckoutError) return NextResponse.json({ error: err.message, ...(err.code ? { code: err.code } : {}) }, { status: err.status });
    console.error("Booking a call failed", err);
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
  }
}
