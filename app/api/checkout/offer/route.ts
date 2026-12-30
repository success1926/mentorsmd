import { NextResponse } from "next/server";
import { readBody } from "@/lib/body";
import { CheckoutError, startOfferCheckout } from "@/lib/hourCheckout";
import { recordOnsiteRules, requestMeta } from "@/lib/legal";
import { CHECKOUT_TICK_MISSING } from "@/lib/onsiteRules";
import { RATE_LIMITS, rateLimit, tooMany } from "@/lib/rateLimit";
import { getSession, sessionUser } from "@/lib/session";

// The Buy buttons on a mentor's profile (Hourly, bundles, specialized
// packages) post here with { gigId, plan: { services, note } } (what it's for, lib/notebook/plan.ts). Checks (student, offer on sale,
// mentor listed, unlocked, under-18 rule), then MentorsMD credit first and
// Stripe Checkout for the rest (lib/hourCheckout.ts). Answers { url }: the
// Stripe page, or the new package page when credit covered everything.
export async function POST(req: Request) {
  const me = sessionUser(await getSession());
  if (!me || me.role !== "BUYER") {
    return NextResponse.json({ error: "Only student accounts can buy" }, { status: 403 });
  }
  const studentId = me.id;
  const r = await rateLimit(RATE_LIMITS.messagesPerMinute, `checkout:${studentId}`);
  if (!r.ok) return tooMany(r.retryAfterSec, "Please wait a moment and try again.");
  const body = await readBody(req);
  if (typeof body.gigId !== "string") return NextResponse.json({ error: "Package not found" }, { status: 404 });
  if (body.rules !== true) return NextResponse.json({ error: CHECKOUT_TICK_MISSING, code: "RULES" }, { status: 400 });
  await recordOnsiteRules({ id: studentId, email: me.email }, "CHECKOUT", requestMeta(req)).catch((err) => console.error("Couldn't record the on-site rules:", err));
  try {
    const { url } = await startOfferCheckout({ id: studentId, email: me.email }, body.gigId, body.plan);
    return NextResponse.json({ url });
  } catch (err) {
    if (err instanceof CheckoutError) return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
    console.error("Offer checkout failed", err);
    return NextResponse.json({ error: "Couldn't start checkout. Please try again." }, { status: 500 });
  }
}
