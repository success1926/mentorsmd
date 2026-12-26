import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { adminCan } from "@/lib/adminTeam";
import { ORDER_VIEW_PERMISSIONS } from "@/lib/adminPermissions";
import { fileRedirect } from "@/lib/storage";
import { requireUser } from "@/lib/session";

// Download the file on an hours-log entry (written work). Only the student
// and mentor on the package, or an admin who can open orders.
export async function GET(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = await requireUser();
  if (me instanceof NextResponse) return me;
  const userId = me.id;
  const entry = await prisma.hourEntry.findUnique({ where: { id: params.id }, select: { fileUrl: true, fileName: true, order: { select: { buyerId: true, sellerId: true } } } });
  if (!entry?.fileUrl) return NextResponse.json({ error: "File not found" }, { status: 404 });
  const party = entry.order.buyerId === userId || entry.order.sellerId === userId;
  if (!party && !(me.role === "ADMIN" && (await adminCan(ORDER_VIEW_PERMISSIONS)))) {
    return NextResponse.json({ error: "File not found" }, { status: 404 });
  }
  return fileRedirect(entry.fileUrl, entry.fileName, req);
}
