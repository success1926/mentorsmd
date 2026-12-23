import { NextResponse } from "next/server";
import { isAuthorizedCron } from "@/lib/cron";
import { retryFailedPayouts } from "@/lib/payouts";

export const maxDuration = 300;
export const dynamic = "force-dynamic";

// Every day (vercel.json): tries failed mentor payouts again, once Stripe
// has enough cleared money (lib/payouts.ts retryFailedPayouts).
export async function GET(req: Request) {
  if (!isAuthorizedCron(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json(await retryFailedPayouts());
}
