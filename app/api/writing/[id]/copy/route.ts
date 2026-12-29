import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { docForUser, logEvent } from "@/lib/writing";
import { LIMITS } from "@/lib/writingRules";

// Make a Copy: a new file beside this one with what the main draft says now.
// Private until the student shares it.
export async function POST(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = await requireUser();
  if (me instanceof NextResponse) return me;
  const a = await docForUser(params.id, me);
  if (!a || a.viewer !== "student") return NextResponse.json({ error: "File not found" }, { status: 404 });
  if ((await prisma.writingDoc.count({ where: { studentId: me.id, deletedAt: null } })) >= LIMITS.docsPerStudent) return NextResponse.json({ error: "You have too many files. Delete some you don't need." }, { status: 400 });
  const main = await prisma.writingDraft.findFirst({ where: { docId: a.doc.id, isMain: true } });
  const d = a.doc;
  const copy = await prisma.writingDoc.create({
    data: {
      studentId: me.id, title: `Copy of ${d.title}`.slice(0, LIMITS.title), type: d.type, kind: d.kind, folder: d.folder, folderId: d.folderId, limitCount: d.limitCount, limitUnit: d.limitUnit,
      drafts: { create: { name: "Draft 1", isMain: true, html: main?.html ?? "", sheet: (main?.sheet ?? undefined) as Prisma.InputJsonValue | undefined } },
    },
  });
  await logEvent(copy.id, me.id, "COPIED", d.title);
  return NextResponse.json({ id: copy.id });
}
