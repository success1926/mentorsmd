// Checkout for the hourly redesign (docs/redesign-2026-10.md sections 4
// and 6): buying an offer (hourly, hour bundle, specialized package),
// adding hours to a package (top-up), and paying for a single call
// (pay-per-call). Server only.
//
// How every checkout works:
//   1. The student's MentorsMD credit is applied first (lib/credit.ts). It's
//      taken straight away (a SPENT entry on the order or top-up), so it
//      can't be spent twice by two checkouts open at the same time.
//   2. If credit covers everything, the order / top-up is paid right here,
//      with no Stripe page.
//   3. Otherwise Stripe charges the rest: on the website a Stripe Checkout
//      page, in the phone app Stripe's payment sheet (a PaymentIntent with
//      metadata channel "app", Apple Pay and Google Pay included). The money
//      lands in our Stripe balance (separate charges and transfers: mentors
//      are paid monthly). The webhook (app/api/webhooks/stripe) fulfils it,
//      once, however many times Stripe sends the event.
//   4. If the Stripe page expires, the student cancels it or closes the
//      app's payment sheet (or leaves it for an hour), the order / top-up
//      is cancelled and the credit given back (once).
import crypto from "crypto";
import Stripe from "stripe";
import { prisma } from "@/lib/prisma";
import { DEMO_ONLY, canMeet } from "@/lib/demo";
import { OWN_PROFILE } from "@/lib/sides";
import { stripe } from "@/lib/stripe";
import { siteUrl } from "@/lib/siteUrl";
import { firstName, money } from "@/lib/format";
import { hoursLabel, offerMinutes, offerRate, priceFor } from "@/lib/pricing";
import { hoursSummary, isBlockMinutes, LOW_HOURS_MINUTES, splitCredit, TOP_UP_HOURS } from "@/lib/hours";
import { finishPhase } from "@/lib/finishing";
import { creditBalance, lockCredit, reverseCredit, spendCredit } from "@/lib/credit";
import { isMentorListed } from "@/lib/mentor";
import { gateBlockReason } from "@/lib/gate";
import { isUnlocked } from "@/lib/unlock";
import { blockBetween } from "@/lib/blocks";
import { ensureHourlyOffer } from "@/lib/offers";
import { payoutsState } from "@/lib/stripeAccountStatus";
import { CallError, bookCall, mentorScheduleSelect, openSlotsFor, orderForCallsInclude } from "@/lib/callBooking";
import { dayInZone, tzOrDefault } from "@/lib/tz";
import { sendCallTimeTakenEmail, sendHoursAddedEmail, sendOrderPaidEmail, sendPackagePurchasedEmail, SITE_URL } from "@/lib/email";
import { sendParentReceipt } from "@/lib/minors";
import { reportError } from "@/lib/sentry";
import { owedToStudent } from "@/lib/owedRefunds";
import { cleanPlan, planLabel, type Plan } from "@/lib/notebook/plan";
import { aiCheckAndFlag } from "@/lib/messageSafety";
import { addToPlan, fillNotebook } from "@/lib/notebookPlan";

// Unpaid Stripe pages expire after 1 hour (Stripe's minimum is 30 minutes).
const SESSION_MINUTES = 60;

export class CheckoutError extends Error {
  constructor(message: string, public status = 400, public code?: string) {
    super(message);
  }
}

type Buyer = { id: string; email?: string | null };

// ---------- Who can buy ----------

// The same rules as the profile's Buy buttons: a student, a listed mentor
// with payouts set up, the account gate (date of birth, legal, parental
// consent), the under-18 rule, no block, and the mentor is unlocked.
async function assertCanBuy(studentId: string, mentorId: string) {
  const [student, mentor] = await Promise.all([
    prisma.user.findUnique({ where: { id: studentId }, select: { role: true, minorStatus: true, safetyHoldAt: true } }),
    prisma.user.findUnique({ where: { id: mentorId } }),
  ]);
  if (!student || student.role !== "BUYER") throw new CheckoutError("Only student accounts can buy", 403);
  if (!mentor || mentor.role !== "SELLER") throw new CheckoutError("That mentor doesn't exist", 404);
  if (mentor.linkedUserId === studentId) throw new CheckoutError(OWN_PROFILE, 403);
  if (!canMeet(studentId, mentorId)) throw new CheckoutError(DEMO_ONLY, 403);
  if (!isMentorListed(mentor)) throw new CheckoutError("This mentor isn't taking new orders right now");
  const payouts = await payoutsState(mentor.stripeAccountId);
  if (payouts === "unknown") throw new CheckoutError("We can't take payments right now. Please try again in a few minutes.", 503);
  if (payouts !== "ready") throw new CheckoutError("This mentor hasn't finished setting up payouts yet");
  if (student.safetyHoldAt) throw new CheckoutError("Your account is paused while our team reviews it.", 403);
  const gate = await gateBlockReason(studentId);
  if (gate) throw new CheckoutError(gate, 403, "ACCOUNT_GATE");
  if (student.minorStatus && !mentor.acceptsMinors) throw new CheckoutError("This mentor works with students 18 and over.", 403);
  const blocks = await blockBetween(studentId, mentorId);
  if (blocks.iBlocked || blocks.theyBlocked) throw new CheckoutError("You can't buy from this mentor.", 403);
  if (!(await isUnlocked(studentId, mentorId))) throw new CheckoutError("Message or book an intro call to unlock", 403, "LOCKED");
  return mentor;
}

// ---------- Stripe ----------

async function stripePage(opts: {
  name: string;
  description: string;
  chargeCents: number;
  creditCents: number;
  email?: string | null;
  metadata: Record<string, string>;
  successUrl: string;
  cancelUrl: string;
}) {
  const description = (opts.creditCents > 0 ? `MentorsMD credit applied: ${money(opts.creditCents)}. ` : "") + opts.description;
  return stripe.checkout.sessions.create({
    mode: "payment",
    payment_method_types: ["card"],
    line_items: [
      {
        price_data: {
          currency: "usd",
          product_data: { name: opts.name.slice(0, 250), description: description.slice(0, 500) || undefined },
          unit_amount: opts.chargeCents,
        },
        quantity: 1,
      },
    ],
    metadata: opts.metadata,
    // receipt_email: Stripe emails the student its own receipt once the
    // payment goes through (in live mode even if the dashboard setting
    // "Email customers about successful payments" is off).
    payment_intent_data: { metadata: opts.metadata, receipt_email: opts.email || undefined },
    customer_email: opts.email || undefined,
    expires_at: Math.floor(Date.now() / 1000) + SESSION_MINUTES * 60,
    success_url: opts.successUrl,
    cancel_url: opts.cancelUrl,
  });
}

// When Stripe will let us move this payment's money (used by payouts).
export async function fundsAvailableFor(payment: Stripe.Checkout.Session | string | null): Promise<Date | null> {
  try {
    const intentId = typeof payment === "string" ? payment : (payment?.payment_intent as string | null);
    if (!intentId) return null;
    const pi = await stripe.paymentIntents.retrieve(intentId, { expand: ["latest_charge.balance_transaction"] });
    const charge = pi.latest_charge as Stripe.Charge | null;
    const txn = charge?.balance_transaction as Stripe.BalanceTransaction | undefined;
    return txn?.available_on ? new Date(txn.available_on * 1000) : null;
  } catch (err) {
    console.error("Failed to look up funds availability:", err);
    return null;
  }
}

// The phone app's payment sheet (Stripe's own sheet, with Apple Pay and
// Google Pay). Same amount, wording and metadata as the website's Stripe
// page, plus channel "app" so the webhook knows to fulfil it from the
// PaymentIntent (a Checkout page's PaymentIntent is ignored there; its
// session is used instead).
async function appPaymentIntent(opts: { description: string; chargeCents: number; creditCents: number; email?: string | null; metadata: Record<string, string>; key: string }) {
  const description = (opts.creditCents > 0 ? `MentorsMD credit applied: ${money(opts.creditCents)}. ` : "") + opts.description;
  return stripe.paymentIntents.create(
    {
      amount: opts.chargeCents,
      currency: "usd",
      automatic_payment_methods: { enabled: true },
      description: description.slice(0, 1000),
      metadata: { ...opts.metadata, channel: "app" },
      receipt_email: opts.email || undefined,
    },
    { idempotencyKey: `app-payment-${opts.key}` }
  );
}

// What the app gets back: paid already (credit covered everything), or
// what the payment sheet needs.
export type AppPayment =
  | { paid: true; orderId: string; topUpId?: string }
  | { paid: false; orderId: string; topUpId?: string; clientSecret: string; paymentIntentId: string; chargeCents: number; creditCents: number };

// ---------- New orders ----------

type NewOrder = {
  student: Buyer;
  mentor: { id: string; name: string };
  gigId: string;
  kind: "HOURLY" | "BUNDLE" | "SPECIALIZED" | "PAY_PER_CALL";
  minutes: number;
  rateCents: number;
  format: string | null;
  title: string;
  description: string;
  requestedCallStart?: Date | null;
  // What they'll work on (the checkout's "What Will You Work On Together?").
  plan?: Plan;
};

// Creates the order and takes the credit (the shared first half of a
// checkout). chargeCents is what Stripe still has to charge.
async function reserveOrder(o: NewOrder) {
  const total = priceFor(o.minutes, o.rateCents);
  if (total <= 0) throw new CheckoutError("This isn't available to buy right now");
  // One conversation per student and mentor; the order's messages live there.
  const conversation = await prisma.conversation.upsert({
    where: { buyerId_sellerId: { buyerId: o.student.id, sellerId: o.mentor.id } },
    update: {},
    create: { buyerId: o.student.id, sellerId: o.mentor.id },
  });

  const { order, chargeCents, creditCents } = await prisma.$transaction(async (tx) => {
    await lockCredit(tx, o.student.id);
    const split = splitCredit(total, await creditBalance(o.student.id, tx));
    const paidNow = split.chargeCents === 0;
    // Paid with credit there's no Stripe page to stop a second press (two
    // tabs, or the app trying again), so the same purchase isn't repeated.
    if (paidNow && (await tx.order.count({ where: { buyerId: o.student.id, gigId: o.gigId, minutesPurchased: o.minutes, status: "IN_ESCROW", paidAt: { gt: new Date(Date.now() - 60_000) } } }))) {
      throw new CheckoutError("You just bought this. Look in My Packages, or wait a minute to buy it again.", 409);
    }
    const order = await tx.order.create({
      data: {
        gigId: o.gigId,
        buyerId: o.student.id,
        sellerId: o.mentor.id,
        conversationId: conversation.id,
        amount: total,
        status: paidNow ? "IN_ESCROW" : "PENDING_PAYMENT",
        paidAt: paidNow ? new Date() : null,
        kind: o.kind,
        minutesPurchased: o.minutes,
        rateCents: o.rateCents,
        format: o.format,
        packageTitle: o.title,
        packageDescription: o.description,
        creditAppliedCents: split.creditCents,
        requestedCallStart: o.requestedCallStart ?? null,
        planServices: o.plan?.services ?? [],
        planNote: o.plan?.note ?? null,
      },
    });
    await spendCredit(tx, { userId: o.student.id, amountCents: split.creditCents, orderId: order.id, note: o.title });
    return { order, ...split };
  });
  return { order, chargeCents, creditCents };
}

async function createOrderCheckout(o: NewOrder): Promise<{ url: string; orderId: string }> {
  const { order, chargeCents, creditCents } = await reserveOrder(o);
  if (chargeCents === 0) {
    await afterOrderPaid(order.id);
    return { url: `/orders/${order.id}?success=true`, orderId: order.id };
  }

  try {
    const session = await stripePage({
      name: o.title,
      description: o.description,
      chargeCents,
      creditCents,
      email: o.student.email,
      metadata: {
        orderId: order.id,
        kind: o.kind,
        // Pay-per-call: the time picked, re-checked when the payment clears.
        ...(o.requestedCallStart ? { callStart: o.requestedCallStart.toISOString(), callMinutes: String(o.minutes) } : {}),
      },
      // Stripe fills in {CHECKOUT_SESSION_ID}: the order page uses it as a
      // back-up if the webhook is slow (confirmOrderFromSession).
      successUrl: `${siteUrl()}/orders/${order.id}?success=true&session_id={CHECKOUT_SESSION_ID}`,
      cancelUrl: `${siteUrl()}/api/checkout/cancel?orderId=${order.id}&k=${cancelKey(order.id)}`,
    });
    await prisma.order.update({ where: { id: order.id }, data: { stripePaymentIntentId: session.id } });
    return { url: session.url!, orderId: order.id };
  } catch (err) {
    // No Stripe page: nothing can be paid, so undo the order and the credit.
    await undoCheckout({ orderId: order.id });
    console.error("Stripe checkout failed", err);
    throw new CheckoutError("Couldn't start checkout. Please try again.", 502);
  }
}

// The phone app's version of createOrderCheckout: the payment sheet
// instead of a Stripe page.
async function createOrderAppPayment(o: NewOrder): Promise<AppPayment> {
  const { order, chargeCents, creditCents } = await reserveOrder(o);
  if (chargeCents === 0) {
    await afterOrderPaid(order.id);
    return { paid: true, orderId: order.id };
  }
  try {
    const intent = await appPaymentIntent({
      description: `${o.title}. ${o.description}`,
      chargeCents,
      creditCents,
      email: o.student.email,
      metadata: {
        orderId: order.id,
        kind: o.kind,
        ...(o.requestedCallStart ? { callStart: o.requestedCallStart.toISOString(), callMinutes: String(o.minutes) } : {}),
      },
      key: `order-${order.id}`,
    });
    await prisma.order.update({ where: { id: order.id }, data: { stripePaymentIntentId: intent.id } });
    return { paid: false, orderId: order.id, clientSecret: intent.client_secret!, paymentIntentId: intent.id, chargeCents, creditCents };
  } catch (err) {
    await undoCheckout({ orderId: order.id });
    console.error("Stripe app payment failed", err);
    throw new CheckoutError("Couldn't start checkout. Please try again.", 502);
  }
}

// Buy an offer from the mentor's profile (Hourly, a bundle, a specialized package).
// plan: what it's for ({ services, note }). Older app builds don't send one.
export async function startOfferCheckout(student: Buyer, gigId: string, plan?: unknown) {
  return createOrderCheckout({ ...(await offerOrder(student, gigId)), plan: cleanPlan(plan) });
}
export async function startOfferAppPayment(student: Buyer, gigId: string, plan?: unknown) {
  return createOrderAppPayment({ ...(await offerOrder(student, gigId)), plan: cleanPlan(plan) });
}

async function offerOrder(student: Buyer, gigId: string): Promise<NewOrder> {
  const gig = await prisma.gig.findUnique({ where: { id: gigId } });
  if (!gig || !gig.active || !gig.kind || !["HOURLY", "BUNDLE", "SPECIALIZED"].includes(gig.kind)) throw new CheckoutError("Package not found", 404);
  const mentor = await assertCanBuy(student.id, gig.sellerId);
  const rateCents = offerRate(gig, mentor.hourlyRateCents);
  const minutes = offerMinutes(gig);
  if (!rateCents || !minutes) throw new CheckoutError("This isn't available to buy right now");
  // Not "1 hour": students add hours to it later, and emails reuse the name.
  const title = gig.kind === "HOURLY" ? "Hourly package" : gig.title;
  return {
    student,
    mentor,
    gigId: gig.id,
    kind: gig.kind as NewOrder["kind"],
    minutes,
    rateCents,
    format: gig.format,
    title,
    description: gig.description,
  };
}

// A single 30- or 60-minute call at the mentor's hourly rate, when the
// student has no hours left with them (or no package). The time picked is
// checked now and again when the payment clears.
export async function startPayPerCallCheckout(student: Buyer, mentorId: string, start: Date, minutes: unknown) {
  return createOrderCheckout(await payPerCallOrder(student, mentorId, start, minutes));
}
export async function startPayPerCallAppPayment(student: Buyer, mentorId: string, start: Date, minutes: unknown) {
  return createOrderAppPayment(await payPerCallOrder(student, mentorId, start, minutes));
}

async function payPerCallOrder(student: Buyer, mentorId: string, start: Date, minutes: unknown): Promise<NewOrder> {
  if (!isBlockMinutes(minutes)) throw new CheckoutError("Pick a 30- or 60-minute call");
  const mentor = await assertCanBuy(student.id, mentorId);
  if (!mentor.hourlyRateCents) throw new CheckoutError("This mentor hasn't set an hourly rate yet");
  if (start.getTime() < Date.now() + 5 * 60_000) throw new CheckoutError("Pick a time in the future.");
  const schedule = await prisma.user.findUniqueOrThrow({ where: { id: mentorId }, select: mentorScheduleSelect });
  const slots = await openSlotsFor(schedule, student.id, minutes, { onlyDay: dayInZone(start, tzOrDefault(schedule.timeZone)) });
  if (!slots.some((s) => s.getTime() === start.getTime())) throw new CheckoutError("That time isn't available anymore. Please pick another.", 409);
  const hourly = await ensureHourlyOffer(mentorId);
  const label = minutes === 60 ? "1-hour call" : "30-minute call";
  return {
    student,
    mentor,
    gigId: hourly.id,
    kind: "PAY_PER_CALL",
    minutes,
    rateCents: mentor.hourlyRateCents,
    format: "LIVE",
    // Just "30-minute call": emails and pages already add "with <name>",
    // and the Stripe page shows the description below.
    title: label,
    description: `One ${label} on ${firstName(mentor.name)}'s calendar, at their hourly rate.`,
    requestedCallStart: start,
  };
}

// Everything that happens once an order is paid (by Stripe or by credit):
// emails, the parent's receipt, and for pay-per-call, booking the call.
async function afterOrderPaid(orderId: string) {
  const order = await prisma.order.findUnique({ where: { id: orderId }, include: { seller: { select: { name: true, email: true } }, buyer: { select: { name: true, email: true } }, gig: { select: { title: true } } } });
  if (!order) return;
  // Book the picked time first: a Stripe retry sees the order already paid
  // and won't run this again, so the booking shouldn't wait on emails.
  if (order.kind === "PAY_PER_CALL" && order.requestedCallStart) await bookRequestedCall(orderId);
  // Their Notebook, before the emails that mention it. A problem here never
  // holds up the purchase: the package page fills it in again.
  await fillNotebook(orderId).catch((err) => reportError("Couldn't fill the Notebook in", err, { orderId }));
  const title = order.packageTitle || order.gig.title;
  const orderUrl = `${SITE_URL}/orders/${order.id}`;
  if (order.planNote) await aiCheckAndFlag(order.planNote, "message", { subjectUserId: order.buyerId, refId: `plan:${order.id}` }).catch(() => {});
  const workingOn = [...order.planServices.map(planLabel), order.planNote].filter(Boolean).join(", ");
  await sendOrderPaidEmail(order.seller.email, title, order.buyer.name, orderUrl, workingOn).catch((err) => console.error("Failed to send order-paid email:", err));
  await sendPackagePurchasedEmail(order.buyer.email, {
    packageTitle: title,
    mentorName: order.seller.name,
    hours: hoursLabel(order.minutesPurchased),
    rate: money(order.rateCents || 0),
    amount: money(order.amount),
    creditApplied: order.creditAppliedCents > 0 ? money(order.creditAppliedCents) : "",
    orderUrl,
  }).catch((err) => console.error("Failed to send purchase email:", err));
  // Students under 18: their parent or guardian gets a receipt (#109).
  await sendParentReceipt(orderId).catch((err) => console.error("Failed to send the parent receipt:", err));
}

// Pay-per-call: books the time the student picked before paying. If it was
// taken meanwhile, the paid order stays (with its minutes) and the student
// is asked to pick another time on the order page.
async function bookRequestedCall(orderId: string) {
  const order = await prisma.order.findUnique({ where: { id: orderId }, include: orderForCallsInclude });
  if (!order?.requestedCallStart) return;
  try {
    await bookCall(order, order.requestedCallStart, { id: order.buyerId, isMentor: false }, order.minutesPurchased, { pickedBeforePayment: true });
    await prisma.order.update({ where: { id: orderId }, data: { requestedCallStart: null } });
  } catch (err) {
    if (err instanceof CallError && err.status === 403) {
      // Blocked between paying and booking: no other time will work either.
      const note = `[NEEDS MANUAL CHECK] Pay-per-call order ${orderId} was paid but can't be booked: the student and mentor have blocked each other. Give the student MentorsMD credit.`;
      console.error(note);
      await reportError(note, undefined, { orderId }, "fatal");
      return;
    }
    if (!(err instanceof CallError)) console.error("Booking a paid call failed", orderId, err);
    await sendCallTimeTakenEmail(order.buyer.email, { mentorName: order.seller.name, packageTitle: order.packageTitle || order.gig.title, orderUrl: `${SITE_URL}/orders/${orderId}` }).catch(() => {});
  }
}

// Webhook: Stripe says the order's page was paid. Only PENDING_PAYMENT ->
// IN_ESCROW, once.
// payment: the Checkout Session (website) or the PaymentIntent id (app).
export async function fulfilOrderPayment(orderId: string, payment: Stripe.Checkout.Session | string) {
  const ref = typeof payment === "string" ? payment : payment.id;
  const fundsAvailableAt = await fundsAvailableFor(payment);
  const claim = await prisma.order.updateMany({
    where: { id: orderId, status: "PENDING_PAYMENT", buyer: { deletedAt: null }, seller: { deletedAt: null } },
    data: { status: "IN_ESCROW", fundsAvailableAt, stripePaymentIntentId: ref, paidAt: new Date() },
  });
  if (claim.count === 1) {
    await afterOrderPaid(orderId);
    return;
  }
  // Either account was deleted before the payment arrived: nobody could use the package.
  if (await prisma.order.count({ where: { id: orderId, status: "PENDING_PAYMENT", OR: [{ buyer: { deletedAt: { not: null } } }, { seller: { deletedAt: { not: null } } }] } })) await cancelUnpaid({ orderId }, "The account was deleted");
  const order = await prisma.order.findUnique({ where: { id: orderId }, select: { status: true, amount: true, creditAppliedCents: true, buyerId: true } });
  if (order?.status === "CANCELLED") {
    // Paid after we cancelled it (shouldn't happen: a cancelled page is
    // expired first). Someone needs to look.
    const note = `[NEEDS MANUAL CHECK] Order ${orderId} was paid on Stripe (${ref}) after it was cancelled; its credit may have been given back. Refund the payment or reopen the order.`;
    // The credit was given back when it was cancelled: only the card part is owed.
    await owedToStudent({ key: `order:${orderId}`, amountCents: order.amount - order.creditAppliedCents, reason: "Paid after the checkout was cancelled", orderId, studentId: order.buyerId, stripeRef: ref });
    console.error(note);
    await reportError(note, undefined, { orderId }, "fatal");
  }
}

// Back-up for the webhook: the student returns from Stripe with the page's
// session id, and the order page asks us to check it. The session is read
// from Stripe itself (never trusted from the browser), must be this
// student's order and paid; then it's fulfilled exactly as the webhook
// would (once, however many times this and the webhook run).
export async function confirmOrderFromSession(orderId: string, buyerId: string, sessionId: string): Promise<boolean> {
  if (!/^cs_[A-Za-z0-9_]+$/.test(sessionId)) return false;
  const order = await prisma.order.findUnique({ where: { id: orderId }, select: { buyerId: true, status: true, kind: true } });
  if (!order || order.buyerId !== buyerId || !order.kind) return false;
  if (order.status !== "PENDING_PAYMENT") return order.status !== "CANCELLED";
  const session = await stripe.checkout.sessions.retrieve(sessionId);
  if (session.metadata?.orderId !== orderId || session.metadata?.topUpId || session.payment_status !== "paid") return false;
  await fulfilOrderPayment(orderId, session);
  return true;
}

// ---------- Top-ups ----------

// "Add hours": 1, 2, 3 or 5 hours at the order's own per-hour rate.
// Creates the top-up and takes the credit (the shared first half).
async function reserveTopUp(student: Buyer, orderId: string, hours: unknown, rawPlan?: unknown) {
  const plan = cleanPlan(rawPlan);
  if (typeof hours !== "number" || !TOP_UP_HOURS.includes(hours)) throw new CheckoutError("Pick how many hours to add");
  const order = await prisma.order.findUnique({ where: { id: orderId }, include: { seller: { select: { name: true } }, gig: { select: { title: true } } } });
  if (!order || order.buyerId !== student.id || !order.kind) throw new CheckoutError("Package not found", 404);
  const phase = finishPhase(order);
  if (phase !== "WORKING" && phase !== "AWAITING_STUDENT") throw new CheckoutError(phase === "DISPUTED" ? "Hours can't be added while a dispute is open." : "This package isn't active anymore.");
  if (!order.rateCents) throw new CheckoutError("This package can't take more hours");
  // An existing package: the mentor may be paused for new students, but
  // the account gate and blocks still apply.
  const gate = await gateBlockReason(student.id);
  if (gate) throw new CheckoutError(gate, 403, "ACCOUNT_GATE");
  if (await prisma.user.count({ where: { id: student.id, safetyHoldAt: { not: null } } })) throw new CheckoutError("Your account is paused while our team reviews it.", 403);
  const blocks = await blockBetween(student.id, order.sellerId);
  if (blocks.iBlocked || blocks.theyBlocked) throw new CheckoutError("You can't add hours with this mentor.", 403);
  const minutes = hours * 60;
  const total = priceFor(minutes, order.rateCents);
  const title = order.packageTitle || order.gig.title;

  const { topUp, chargeCents, creditCents } = await prisma.$transaction(async (tx) => {
    await lockCredit(tx, student.id);
    const split = splitCredit(total, await creditBalance(student.id, tx));
    // Credit pays for it all, so nothing stops a double click: the same hours
    // on the same package a moment ago are not added again.
    if (split.chargeCents === 0) {
      const again = await tx.hourTopUp.count({
        where: { orderId, minutes, creditAppliedCents: total, status: { in: ["PENDING", "PAID"] }, createdAt: { gte: new Date(Date.now() - 60_000) } },
      });
      if (again) throw new CheckoutError("You just added these hours. Refresh the page to see them.", 409);
    }
    const topUp = await tx.hourTopUp.create({
      data: { orderId, buyerId: student.id, minutes, rateCents: order.rateCents!, amountCents: total, creditAppliedCents: split.creditCents, status: "PENDING", planServices: plan.services, planNote: plan.note },
    });
    await spendCredit(tx, { userId: student.id, amountCents: split.creditCents, orderId, topUpId: topUp.id, note: `Hours added: ${title}` });
    return { topUp, ...split };
  });
  return { topUp, chargeCents, creditCents, minutes, title, order };
}

export async function startTopUpCheckout(student: Buyer, orderId: string, hours: unknown, plan?: unknown) {
  const { topUp, chargeCents, creditCents, minutes, title, order } = await reserveTopUp(student, orderId, hours, plan);
  if (chargeCents === 0) {
    await applyTopUp(topUp.id, null);
    return { url: `/orders/${orderId}?hours_added=1` };
  }
  try {
    const session = await stripePage({
      name: `${hoursLabel(minutes)} more: ${title}`,
      description: `${hoursLabel(minutes)} with ${order.seller.name} at ${money(order.rateCents)}/hr.`,
      chargeCents,
      creditCents,
      email: student.email,
      metadata: { topUpId: topUp.id, orderId },
      successUrl: `${siteUrl()}/orders/${orderId}?hours_added=1`,
      cancelUrl: `${siteUrl()}/api/checkout/cancel?topUpId=${topUp.id}&k=${cancelKey(topUp.id)}`,
    });
    await prisma.hourTopUp.update({ where: { id: topUp.id }, data: { stripeSessionId: session.id } });
    return { url: session.url! };
  } catch (err) {
    await undoCheckout({ topUpId: topUp.id });
    console.error("Stripe top-up checkout failed", err);
    throw new CheckoutError("Couldn't start checkout. Please try again.", 502);
  }
}

// The phone app's "Add hours": the payment sheet instead of a Stripe page.
export async function startTopUpAppPayment(student: Buyer, orderId: string, hours: unknown, plan?: unknown): Promise<AppPayment> {
  const { topUp, chargeCents, creditCents, minutes, title, order } = await reserveTopUp(student, orderId, hours, plan);
  if (chargeCents === 0) {
    await applyTopUp(topUp.id, null);
    return { paid: true, orderId, topUpId: topUp.id };
  }
  try {
    const intent = await appPaymentIntent({
      description: `${hoursLabel(minutes)} more: ${title}. ${hoursLabel(minutes)} with ${order.seller.name} at ${money(order.rateCents!)}/hr.`,
      chargeCents,
      creditCents,
      email: student.email,
      metadata: { topUpId: topUp.id, orderId },
      key: `topup-${topUp.id}`,
    });
    await prisma.hourTopUp.update({ where: { id: topUp.id }, data: { stripePaymentIntentId: intent.id } });
    return { paid: false, orderId, topUpId: topUp.id, clientSecret: intent.client_secret!, paymentIntentId: intent.id, chargeCents, creditCents };
  } catch (err) {
    await undoCheckout({ topUpId: topUp.id });
    console.error("Stripe app top-up payment failed", err);
    throw new CheckoutError("Couldn't start checkout. Please try again.", 502);
  }
}

// Adds a paid top-up's minutes to its order, once.
// payment: the Checkout Session (website), the PaymentIntent id (app), or
// null when credit paid for it all.
export async function applyTopUp(topUpId: string, payment: Stripe.Checkout.Session | string | null) {
  const paidWith =
    typeof payment === "string"
      ? { stripePaymentIntentId: payment }
      : payment
        ? { stripeSessionId: payment.id, stripePaymentIntentId: (payment.payment_intent as string) || null }
        : {};
  const applied = await prisma.$transaction(async (tx) => {
    const claim = await tx.hourTopUp.updateMany({
      where: { id: topUpId, status: "PENDING" },
      data: { status: "PAID", paidAt: new Date(), ...paidWith },
    });
    if (!claim.count) return null;
    const topUp = await tx.hourTopUp.findUniqueOrThrow({ where: { id: topUpId } });
    // Only while the package is still open: the Stripe page can be paid up
    // to an hour after it opened, and the package may have been approved,
    // settled or refunded since. Then the hours aren't added (they'd be
    // unusable, or paid to the mentor as "unused") and an admin refunds it.
    const added = await tx.order.updateMany({
      where: { id: topUp.orderId, status: "IN_ESCROW", approvedAt: null, buyer: { deletedAt: null }, seller: { deletedAt: null } },
      data: { minutesPurchased: { increment: topUp.minutes } },
    });
    // Marked complete and waiting on the student: buying more hours means
    // they're carrying on, so it's open again. Otherwise it would approve
    // itself and pay the new hours to the mentor unused.
    if (added.count) await tx.order.updateMany({ where: { id: topUp.orderId, disputed: false, markedCompleteAt: { not: null } }, data: { markedCompleteAt: null, responseDeadline: null } });
    if (!added.count) {
      await owedToStudent({
        key: `topup:${topUp.id}`,
        amountCents: topUp.amountCents,
        reason: `Hours paid for after the package closed${topUp.creditAppliedCents ? ` (${money(topUp.creditAppliedCents)} of it with credit)` : ""}`,
        orderId: topUp.orderId,
        studentId: topUp.buyerId,
        stripeRef: payment ? (typeof payment === "string" ? payment : payment.id) : null,
      }, tx);
    }
    return { ...topUp, added: added.count > 0 };
  });
  if (applied && !applied.added) {
    const note = `[NEEDS MANUAL CHECK] Top-up ${topUpId} (${applied.minutes} min) on order ${applied.orderId} was paid after the package closed, so the hours weren't added. Refund the payment${applied.creditAppliedCents ? " and the credit used" : ""} to the student.`;
    console.error(note);
    await reportError(note, undefined, { topUpId, orderId: applied.orderId }, "fatal");
    return;
  }
  if (!applied) {
    const t = await prisma.hourTopUp.findUnique({ where: { id: topUpId }, select: { status: true, amountCents: true, creditAppliedCents: true, orderId: true, buyerId: true } });
    if (t?.status === "CANCELLED" && payment) {
      await owedToStudent({ key: `topup:${topUpId}`, amountCents: t.amountCents - t.creditAppliedCents, reason: "Added hours paid for after the checkout was cancelled", orderId: t.orderId, studentId: t.buyerId, stripeRef: typeof payment === "string" ? payment : payment.id });
      const note = `[NEEDS MANUAL CHECK] Top-up ${topUpId} was paid on Stripe (${typeof payment === "string" ? payment : payment.id}) after it was cancelled. Add the hours by hand or refund the payment.`;
      console.error(note);
      await reportError(note, undefined, { topUpId }, "fatal");
    }
    return;
  }
  const order = await prisma.order.findUnique({
    where: { id: applied.orderId },
    include: { buyer: { select: { email: true } }, gig: { select: { title: true } }, hourEntries: true, callBookings: true },
  });
  if (!order) return;
  // What the added hours are for joins the package's plan and the Notebook.
  await addToPlan(order.id, { services: applied.planServices, note: applied.planNote })
    .then(() => fillNotebook(order.id))
    .catch((err) => reportError("Couldn't fill the Notebook in", err, { orderId: order.id }));
  await sendParentReceipt(order.id, applied.id).catch((err) => console.error("Failed to send the parent receipt:", err));
  const left = hoursSummary(order).left;
  // Back above 1 hour: the "1 hour left" email can go again later.
  if (left > LOW_HOURS_MINUTES && order.lowHoursEmailAt) await prisma.order.update({ where: { id: order.id }, data: { lowHoursEmailAt: null } });
  await sendHoursAddedEmail(order.buyer.email, {
    packageTitle: order.packageTitle || order.gig.title,
    hours: hoursLabel(applied.minutes),
    hoursLeft: hoursLabel(left),
    creditApplied: applied.creditAppliedCents > 0 ? money(applied.creditAppliedCents) : "",
    orderUrl: `${SITE_URL}/orders/${order.id}`,
  }).catch((err) => console.error("Hours-added email failed", err));
}

// ---------- Expired / cancelled checkouts ----------

// The Stripe page expired (webhook) or the student left it: cancel the
// order / top-up if it's still unpaid and give the credit back. Both or
// neither: if giving the credit back fails, it stays unpaid and can be
// tried again. neverStarted: only if no Stripe payment was ever saved on it.
export async function cancelUnpaid(target: { orderId?: string; topUpId?: string }, note = "Checkout not completed", opts: { neverStarted?: boolean } = {}) {
  const { orderId, topUpId } = target;
  if (!orderId && !topUpId) return false;
  return prisma.$transaction(async (tx) => {
    const res = topUpId
      ? await tx.hourTopUp.updateMany({
          where: { id: topUpId, status: "PENDING", ...(opts.neverStarted ? { paidAt: null, stripeSessionId: null, stripePaymentIntentId: null } : {}) },
          data: { status: "CANCELLED" },
        })
      : await tx.order.updateMany({
          where: { id: orderId, status: "PENDING_PAYMENT", kind: { not: null }, ...(opts.neverStarted ? { paidAt: null, stripePaymentIntentId: null } : {}) },
          data: { status: "CANCELLED" },
        });
    if (res.count) await reverseCredit(tx, topUpId ? { topUpId } : { orderId }, note);
    return res.count > 0;
  });
}

// Stripe couldn't start the payment, so nothing can be paid: undo the order
// / top-up and the credit. If even that fails, cancelNeverStarted does it.
async function undoCheckout(target: { orderId?: string; topUpId?: string }) {
  await cancelUnpaid(target, "Checkout couldn't start").catch((err) => console.error("Couldn't undo a checkout", target, err));
}

// Every 15 minutes (the call-reminders cron): a checkout the server stopped
// in the middle of, before the Stripe payment was saved on it. Nothing else
// closes these, and the student's credit would stay spent.
// Safe because the link or payment sheet is only given to the student after
// its Stripe id is saved, so one with no id could never have been paid (and
// a Stripe page expires after an hour anyway). The id is checked again in
// the update itself, in case it was saved meanwhile.
const NEVER_STARTED_HOURS = 24;
export async function cancelNeverStarted(now = new Date()) {
  const createdAt = { lt: new Date(now.getTime() - NEVER_STARTED_HOURS * 3600_000) };
  const [orders, topUps] = await Promise.all([
    prisma.order.findMany({ where: { status: "PENDING_PAYMENT", kind: { not: null }, paidAt: null, stripePaymentIntentId: null, createdAt }, select: { id: true }, orderBy: { createdAt: "asc" }, take: 50 }),
    prisma.hourTopUp.findMany({ where: { status: "PENDING", paidAt: null, stripeSessionId: null, stripePaymentIntentId: null, createdAt }, select: { id: true }, orderBy: { createdAt: "asc" }, take: 50 }),
  ]);
  const results = { cancelled: 0, errors: 0 };
  for (const target of [...orders.map((o) => ({ orderId: o.id })), ...topUps.map((t) => ({ topUpId: t.id }))]) {
    try {
      if (await cancelUnpaid(target, undefined, { neverStarted: true })) results.cancelled++;
    } catch (err) {
      console.error("Closing an unstarted checkout failed", target, err);
      results.errors++;
    }
  }
  return results;
}

// The key on a Stripe page's "back" link, so only that link (not a link
// on another site) can cancel the checkout.
const cancelKey = (id: string) =>
  crypto.createHmac("sha256", `${process.env.NEXTAUTH_SECRET || "mentorsmd"}:checkout-cancel`).update(id).digest("hex").slice(0, 32);
function cancelKeyOk(id: string, key: string | undefined) {
  const want = cancelKey(id);
  return !!key && key.length === want.length && crypto.timingSafeEqual(Buffer.from(key), Buffer.from(want));
}

// The student clicked "back" on Stripe: expire that page first (so it can't
// be paid any more), then cancel. If it was already paid, nothing changes.
// Only a website checkout (a Stripe page, "cs_..." id) is cancelled here: an
// app payment sheet ("pi_...") is closed through /api/app/checkout/cancel.
export async function cancelFromStripePage(studentId: string, target: { orderId?: string; topUpId?: string }, key?: string) {
  let sessionId: string | null = null;
  let back = "/orders";
  if (target.topUpId) {
    const t = await prisma.hourTopUp.findUnique({ where: { id: target.topUpId } });
    if (!t || t.buyerId !== studentId) return back;
    sessionId = t.stripeSessionId;
    back = `/orders/${t.orderId}?topup=cancelled`;
    if (t.status !== "PENDING") return back;
    if (!cancelKeyOk(t.id, key)) return back;
  } else if (target.orderId) {
    const o = await prisma.order.findUnique({ where: { id: target.orderId } });
    if (!o || o.buyerId !== studentId) return back;
    sessionId = o.stripePaymentIntentId;
    back = `/mentors/${o.sellerId}?checkout=cancelled`;
    if (o.status !== "PENDING_PAYMENT" || !o.kind) return o.status === "IN_ESCROW" ? `/orders/${o.id}` : back;
    if (!cancelKeyOk(o.id, key)) return back;
  } else {
    return back;
  }
  // Not a Stripe page (an app payment sheet, or no page yet): leave it.
  if (!sessionId?.startsWith("cs_")) return back;
  try {
    const s = await stripe.checkout.sessions.retrieve(sessionId);
    if (s.status === "complete") return back; // paid after all: the webhook handles it
    if (s.status === "open") await stripe.checkout.sessions.expire(sessionId);
  } catch (err) {
    // Can't confirm it's closed: leave it for the "expired" webhook.
    console.error("Couldn't expire the checkout page", err);
    return back;
  }
  await cancelUnpaid(target);
  return back;
}

// ---------- The phone app's payment sheet ----------

type AppTarget = { orderId?: string; topUpId?: string };

// Before an account is deleted: every checkout left open by this student (or
// by students buying from this mentor) is closed on Stripe first, so it
// can't be paid afterwards. Also when gift credit is frozen
// (lib/chargebacks.ts). False when one was just
// paid, is being processed, or couldn't be confirmed closed.
export async function closeOpenCheckouts(userId: string, why = "The account was deleted"): Promise<boolean> {
  const [orders, topUps] = await Promise.all([
    prisma.order.findMany({ where: { OR: [{ buyerId: userId }, { sellerId: userId }], status: "PENDING_PAYMENT", kind: { not: null } }, select: { id: true, stripePaymentIntentId: true } }),
    prisma.hourTopUp.findMany({ where: { OR: [{ buyerId: userId }, { order: { sellerId: userId } }], status: "PENDING" }, select: { id: true, stripeSessionId: true, stripePaymentIntentId: true } }),
  ]);
  const open = [...orders.map((o) => ({ target: { orderId: o.id }, ref: o.stripePaymentIntentId })), ...topUps.map((t) => ({ target: { topUpId: t.id }, ref: t.stripeSessionId ?? t.stripePaymentIntentId }))];
  for (const { target, ref } of open) {
    if (ref?.startsWith("pi_")) {
      if ((await closeAppPayment(target, ref)) !== "cancelled") return false;
      continue;
    }
    if (ref) {
      try {
        const s = await stripe.checkout.sessions.retrieve(ref);
        if (s.status === "complete") return false;
        if (s.status === "open") await stripe.checkout.sessions.expire(ref);
      } catch (err) {
        console.error("Couldn't close an open checkout", why, err);
        return false;
      }
    }
    await cancelUnpaid(target, why);
  }
  return true;
}
// Sheets left open longer than this are cancelled (and the credit given back).
const APP_PAYMENT_MINUTES = 60;

// Webhook (payment_intent.succeeded) and the checks below: an app payment
// went through. Fulfilled once, like a Stripe page.
export async function fulfilAppPayment(intent: Stripe.PaymentIntent) {
  if (intent.status !== "succeeded" || intent.metadata?.channel !== "app") return;
  const { orderId, topUpId } = intent.metadata;
  if (topUpId) {
    await applyTopUp(topUpId, intent.id);
  } else if (orderId) {
    const order = await prisma.order.findUnique({ where: { id: orderId }, select: { kind: true } });
    if (order?.kind) await fulfilOrderPayment(orderId, intent.id);
  }
}

// The student's own app payment (paid with the payment sheet, so its
// PaymentIntent id starts "pi_"), or null. A website checkout (a Stripe page,
// "cs_...") is never touched here: cancelling it here wouldn't close the
// Stripe page, which could then still be paid.
async function pendingAppPayment(studentId: string, target: AppTarget): Promise<{ done: "paid" | "cancelled" | null; intentId: string } | null> {
  if (target.topUpId) {
    const t = await prisma.hourTopUp.findUnique({ where: { id: target.topUpId }, select: { buyerId: true, status: true, stripePaymentIntentId: true, stripeSessionId: true } });
    if (!t || t.buyerId !== studentId || t.stripeSessionId || !t.stripePaymentIntentId?.startsWith("pi_")) return null;
    return { done: t.status === "PAID" ? "paid" : t.status === "CANCELLED" ? "cancelled" : null, intentId: t.stripePaymentIntentId };
  }
  if (target.orderId) {
    const o = await prisma.order.findUnique({ where: { id: target.orderId }, select: { buyerId: true, status: true, kind: true, stripePaymentIntentId: true } });
    if (!o || o.buyerId !== studentId || !o.kind || !o.stripePaymentIntentId?.startsWith("pi_")) return null;
    return { done: o.status === "PENDING_PAYMENT" ? null : o.status === "CANCELLED" ? "cancelled" : "paid", intentId: o.stripePaymentIntentId };
  }
  return null;
}

const matches = (intent: Stripe.PaymentIntent, target: AppTarget) =>
  intent.metadata?.channel === "app" && (target.topUpId ? intent.metadata.topUpId === target.topUpId : intent.metadata.orderId === target.orderId && !intent.metadata.topUpId);

// The app's back-up for a slow webhook, right after the sheet says it's
// paid: asks Stripe itself (never trusts the app) and fulfils it.
// "paid" | "pending" (still processing) | "cancelled" | null (not theirs).
export async function confirmAppPayment(studentId: string, target: AppTarget): Promise<"paid" | "pending" | "cancelled" | null> {
  const p = await pendingAppPayment(studentId, target);
  if (!p) return null;
  if (p.done) return p.done;
  const intent = await stripe.paymentIntents.retrieve(p.intentId);
  if (!matches(intent, target)) return null;
  if (intent.status === "succeeded") {
    await fulfilAppPayment(intent);
    return "paid";
  }
  // Cancelled on Stripe but the webhook hasn't caught up: close it here.
  if (intent.status === "canceled") {
    await cancelUnpaid(target);
    return "cancelled";
  }
  return "pending";
}

// The student closed the payment sheet without paying: cancel the payment
// on Stripe first (so it can't go through later), then the order / top-up,
// and give the credit back. If it was paid after all, it's fulfilled.
export async function cancelAppPayment(studentId: string, target: AppTarget): Promise<"cancelled" | "paid" | "pending" | null> {
  const p = await pendingAppPayment(studentId, target);
  if (!p) return null;
  if (p.done) return p.done;
  return closeAppPayment(target, p.intentId);
}

// Cancels an app payment on Stripe first, then the order / top-up (only
// ever called with a "pi_" id).
async function closeAppPayment(target: AppTarget, intentId: string): Promise<"cancelled" | "paid" | "pending"> {
  if (!intentId.startsWith("pi_")) return "pending";
  try {
    const intent = await stripe.paymentIntents.retrieve(intentId);
    if (intent.status === "succeeded") {
      await fulfilAppPayment(intent);
      return "paid";
    }
    if (intent.status === "processing") return "pending";
    if (intent.status !== "canceled") await stripe.paymentIntents.cancel(intentId);
  } catch (err) {
    // Can't confirm it's closed: leave it for the next try or the cron.
    console.error("Couldn't cancel an app payment", err);
    return "pending";
  }
  await cancelUnpaid(target);
  return "cancelled";
}

// Every 15 minutes (the call-reminders cron): app payment sheets left open
// for more than an hour are closed, like an expired Stripe page. Oldest
// first, a page at a time; a payment Stripe is still processing stays
// pending and is skipped, so it can't hold up the rest.
export async function expireStaleAppPayments(now = new Date()) {
  const before = new Date(now.getTime() - APP_PAYMENT_MINUTES * 60_000);
  const results = { cancelled: 0, paid: 0, pending: 0 };
  const skip = new Set<string>();
  for (let page = 0; page < 10; page++) {
    const orders = await prisma.order.findMany({
      where: { status: "PENDING_PAYMENT", kind: { not: null }, stripePaymentIntentId: { startsWith: "pi_" }, createdAt: { lt: before }, id: { notIn: Array.from(skip) } },
      select: { id: true, stripePaymentIntentId: true },
      orderBy: { createdAt: "asc" },
      take: 50,
    });
    for (const o of orders) {
      const r = await closeAppPayment({ orderId: o.id }, o.stripePaymentIntentId!);
      results[r]++;
      if (r === "pending") skip.add(o.id);
    }
    if (orders.length < 50) break;
  }
  for (let page = 0; page < 10; page++) {
    const topUps = await prisma.hourTopUp.findMany({
      where: { status: "PENDING", stripeSessionId: null, stripePaymentIntentId: { startsWith: "pi_" }, createdAt: { lt: before }, id: { notIn: Array.from(skip) } },
      select: { id: true, orderId: true, stripePaymentIntentId: true },
      orderBy: { createdAt: "asc" },
      take: 50,
    });
    for (const t of topUps) {
      const r = await closeAppPayment({ topUpId: t.id, orderId: t.orderId }, t.stripePaymentIntentId!);
      results[r]++;
      if (r === "pending") skip.add(t.id);
    }
    if (topUps.length < 50) break;
  }
  return results;
}
