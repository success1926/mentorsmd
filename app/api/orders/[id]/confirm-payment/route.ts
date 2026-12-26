import { NextResponse } from "next/server";
import { readBody } from "@/lib/body";
import { confirmOrderFromSession } from "@/lib/hourCheckout";
import { requireUser } from "@/lib/session";

// The student is back from Stripe but the webhook hasn't confirmed the
// payment yet: check the Stripe page directly (lib/hourCheckout.ts).
//   { sessionId }   the cs_... id Stripe put on the return link
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = await requireUser();
  if (me instanceof NextResponse) return me;
  const userId = me.id;
  const body = await readBody(req);
  const sessionId = typeof body.sessionId === "string" ? body.sessionId : "";
  try {
    const paid = await confirmOrderFromSession(params.id, userId, sessionId);
    return NextResponse.json({ paid });
  } catch (err) {
    console.error("Confirming a payment from the Stripe page failed", params.id, err);
    return NextResponse.json({ paid: false });
  }
}
