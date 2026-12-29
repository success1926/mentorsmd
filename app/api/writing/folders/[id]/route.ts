import { NextResponse } from "next/server";
import { readBody } from "@/lib/body";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { LIMITS } from "@/lib/writingRules";

// Rename a folder: { name }. Moving and deleting are in ../../bulk.
export async function PATCH(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = await requireUser();
  if (me instanceof NextResponse) return me;
  const name = String((await readBody(req)).name || "").trim().slice(0, LIMITS.folderName);
  if (!name) return NextResponse.json({ error: "Give the folder a name." }, { status: 400 });
  const r = await prisma.notebookFolder.updateMany({ where: { id: params.id, studentId: me.id, deletedAt: null }, data: { name } });
  if (!r.count) return NextResponse.json({ error: "Folder not found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
