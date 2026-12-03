import { NextResponse } from "next/server";
import { readBody } from "@/lib/body";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";

// A student under 18 (with parental consent) lets that parent read their
// writing on the parent page: { on: boolean }. Shared documents only;
// "Only me" documents stay hidden. Turned off automatically at 18 because
// the parent page itself stops working then.
export async function PATCH(req: Request) {
  const me = await requireUser();
  if (me instanceof NextResponse) return me;
  const u = await prisma.user.findUnique({ where: { id: me.id }, select: { role: true, minorStatus: true } });
  if (u?.role !== "BUYER" || u.minorStatus !== "CONSENTED") {
    return NextResponse.json({ error: "Only students under 18 with a parent's consent can turn this on." }, { status: 400 });
  }
  const b = await readBody(req);
  await prisma.user.update({ where: { id: me.id }, data: { writingParentView: b.on === true } });
  return NextResponse.json({ ok: true, on: b.on === true });
}
