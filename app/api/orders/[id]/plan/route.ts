import { NextResponse } from "next/server";
import { readBody } from "@/lib/body";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { cleanPlan } from "@/lib/notebook/plan";
import { fillNotebook } from "@/lib/notebookPlan";
import { sendCheck } from "@/lib/writing";
import { aiCheckAndFlag, checkNote } from "@/lib/messageSafety";
import { runAfterResponse } from "@/lib/request";
import { sendLive } from "@/lib/realtime";

// "What You're Working On" on a package: { services, note }. Either side
// can change it while the package is open. New things to work on add their
// starter files to the student's Notebook; nothing is ever taken away, and
// nothing private is shared.
export async function PATCH(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = await requireUser();
  if (me instanceof NextResponse) return me;
  const order = await prisma.order.findUnique({ where: { id: params.id }, select: { id: true, kind: true, status: true, buyerId: true, sellerId: true, planNote: true } });
  if (!order?.kind || (order.buyerId !== me.id && order.sellerId !== me.id)) return NextResponse.json({ error: "Package not found" }, { status: 404 });
  if (order.status !== "IN_ESCROW") return NextResponse.json({ error: "This package isn't active anymore." }, { status: 400 });
  const blocked = await sendCheck(me.id, order.buyerId);
  if (blocked) return NextResponse.json({ error: blocked }, { status: 403 });
  const plan = cleanPlan(await readBody(req));
  if (!plan.services.length && !plan.note) return NextResponse.json({ error: "Pick at least one thing you'll work on." }, { status: 400 });
  const check = plan.note && plan.note !== order.planNote ? await checkNote(me.id, plan.note) : null;
  if (check && "error" in check) return NextResponse.json({ error: check.error }, { status: 400 });
  await prisma.order.update({ where: { id: order.id }, data: { planServices: plan.services, planNote: plan.note } });
  const added = await fillNotebook(order.id);
  if (check && "flag" in check) await check.flag(`plan:${order.id}`);
  if (plan.note && plan.note !== order.planNote) runAfterResponse(() => aiCheckAndFlag(plan.note!, "message", { subjectUserId: me.id, refId: `plan:${order.id}:${Date.now()}` }));
  await sendLive([order.buyerId, order.sellerId].filter((id) => id !== me.id), "order", { orderId: order.id });
  return NextResponse.json({ ok: true, added });
}
