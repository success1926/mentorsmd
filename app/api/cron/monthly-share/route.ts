import { NextResponse } from "next/server";
import { isAuthorizedCron } from "@/lib/cron";
import { sendMonthlyShare } from "@/lib/sharePayouts";

export const maxDuration = 120;
export const dynamic = "force-dynamic";

// MentorsMD's own share to its bank (lib/sharePayouts.ts). Scheduled in
// vercel.json for the 25th, the day after mentors are paid, and again four
// hours later in case Stripe was having trouble. Sends at most once a month.
export async function GET(req: Request) {
  if (!isAuthorizedCron(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json(await sendMonthlyShare());
}
