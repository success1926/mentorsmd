import { NextResponse } from "next/server";
import { currentAdmin } from "@/lib/adminTeam";
import { shareSummary } from "@/lib/sharePayouts";

export const dynamic = "force-dynamic";

// Admin -> Orders & payouts, "Money in Stripe": what's held for mentors and
// what goes to MentorsMD's bank next. Read-only.
export async function GET() {
  const admin = await currentAdmin("orders");
  if (!admin) return NextResponse.json({ error: "Admin access required" }, { status: 403 });
  try {
    return NextResponse.json(await shareSummary());
  } catch (err) {
    console.error("Couldn't read the Stripe balance", err);
    return NextResponse.json({ error: "Couldn't reach Stripe" }, { status: 502 });
  }
}
