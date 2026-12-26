import { NextResponse } from "next/server";
import { currentAdmin } from "@/lib/adminTeam";
import { settleOwedRefund } from "@/lib/owedRefunds";

export const dynamic = "force-dynamic";

// "Mark as Settled" on money owed back to a student (money: needs the
// Orders permission). Nothing is refunded here; it only stops holding it.
export async function POST(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const admin = await currentAdmin("orders");
  if (!admin) return NextResponse.json({ error: "Admin access required" }, { status: 403 });
  if (!(await settleOwedRefund(params.id, admin.id))) return NextResponse.json({ error: "This was already settled. Refresh the page." }, { status: 409 });
  return NextResponse.json({ ok: true });
}
