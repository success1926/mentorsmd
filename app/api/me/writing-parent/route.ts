import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { readBody } from "@/lib/body";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { SITE_URL } from "@/lib/email";

// "Let My Parent Read Along": { on: boolean }. Files shared with a mentor
// only; "Only Me" files stay hidden. A student under 18's parent reads on
// the parent page they already have. An adult student gets a private link
// to send; turning it off (or on again) makes the old link stop working.
export async function PATCH(req: Request) {
  const me = await requireUser();
  if (me instanceof NextResponse) return me;
  const u = await prisma.user.findUnique({ where: { id: me.id }, select: { role: true, minorStatus: true } });
  if (u?.role !== "BUYER") return NextResponse.json({ error: "Only students can turn this on." }, { status: 403 });
  if (u.minorStatus && u.minorStatus !== "CONSENTED") return NextResponse.json({ error: "Your parent or guardian needs to give consent first." }, { status: 400 });
  const on = (await readBody(req)).on === true;
  const token = on && !u.minorStatus ? randomBytes(24).toString("hex") : null;
  await prisma.user.update({ where: { id: me.id }, data: { writingParentView: on, writingParentToken: token } });
  return NextResponse.json({ ok: true, on, link: token ? `${SITE_URL}/parent/notebook/${token}` : null });
}
