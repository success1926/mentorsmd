import { NextResponse } from "next/server";
import { readBody } from "@/lib/body";
import { CheckoutError, startTopUpCheckout } from "@/lib/hourCheckout";
import { recordOnsiteRules, requestMeta } from "@/lib/legal";
import { CHECKOUT_TICK_MISSING } from "@/lib/onsiteRules";
import { RATE_LIMITS, rateLimit, tooMany } from "@/lib/rateLimit";
import { getSession, sessionUser } from "@/lib/session";

// "Add hours" on a package: { hours: 1 | 2 | 3 | 5, plan? } at the package's own
// per-hour rate. Credit first, then Stripe Checkout (lib/hourCheckout.ts).
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = sessionUser(await getSession());
  if (!me || me.role !== "BUYER") {
    return NextResponse.json({ error: "Only the student on this package can add hours" }, { status: 403 });
  }
  const studentId = me.id;
  const r = await rateLimit(RATE_LIMITS.messagesPerMinute, `checkout:${studentId}`);
  if (!r.ok) return tooMany(r.retryAfterSec, "Please wait a moment and try again.");
  const body = await readBody(req);
  if (body.rules !== true) return NextResponse.json({ error: CHECKOUT_TICK_MISSING, code: "RULES" }, { status: 400 });
  await recordOnsiteRules({ id: studentId, email: me.email }, "CHECKOUT", requestMeta(req)).catch((err) => console.error("Couldn't record the on-site rules:", err));
  try {
    const { url } = await startTopUpCheckout({ id: studentId, email: me.email }, params.id, Number(body.hours), body.plan);
    return NextResponse.json({ url });
  } catch (err) {
    if (err instanceof CheckoutError) return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
    console.error("Top-up checkout failed", err);
    return NextResponse.json({ error: "Couldn't start checkout. Please try again." }, { status: 500 });
  }
}
