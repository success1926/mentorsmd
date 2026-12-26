import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { adminCan } from "@/lib/adminTeam";
import { ORDER_VIEW_PERMISSIONS } from "@/lib/adminPermissions";
import { deliveryFiles } from "@/lib/deliveries";
import { fileRedirect } from "@/lib/storage";
import { requireUser } from "@/lib/session";

// Download one file from a delivery (by its position in the delivery).
// Only the order's student and mentor, or an admin who can open orders
// (same rule as /api/orders/[id]), get the file.
export async function GET(req: Request, props: { params: Promise<{ id: string; index: string }> }) {
  const params = await props.params;
  const me = await requireUser();
  if (me instanceof NextResponse) return me;
  const userId = me.id;

  if (!/^\d{1,3}$/.test(params.index)) return NextResponse.json({ error: "File not found" }, { status: 404 });
  const delivery = await prisma.delivery.findUnique({
    where: { id: params.id },
    select: { files: true, order: { select: { buyerId: true, sellerId: true } } },
  });
  const file = delivery ? deliveryFiles(delivery.files)[Number(params.index)] : undefined;
  if (!delivery || !file) return NextResponse.json({ error: "File not found" }, { status: 404 });
  const party = delivery.order.buyerId === userId || delivery.order.sellerId === userId;
  if (!party && !(me.role === "ADMIN" && (await adminCan(ORDER_VIEW_PERMISSIONS)))) {
    return NextResponse.json({ error: "File not found" }, { status: 404 });
  }
  return fileRedirect(file.url, file.name, req);
}
