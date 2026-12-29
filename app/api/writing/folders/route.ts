import { NextResponse } from "next/server";
import { readBody } from "@/lib/body";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { folderDepth, studentFolders } from "@/lib/writing";
import { LIMITS } from "@/lib/writingRules";

// A new folder in the student's Notebook: { name, parentId? }.
export async function POST(req: Request) {
  const me = await requireUser();
  if (me instanceof NextResponse) return me;
  if (me.role !== "BUYER") return NextResponse.json({ error: "Only students can add folders." }, { status: 403 });
  const b = await readBody(req);
  const name = String(b.name || "").trim().slice(0, LIMITS.folderName);
  if (!name) return NextResponse.json({ error: "Give the folder a name." }, { status: 400 });
  const folders = await studentFolders(me.id);
  if (folders.length >= LIMITS.folders) return NextResponse.json({ error: "You have too many folders. Delete some you don't need." }, { status: 400 });
  const parentId = typeof b.parentId === "string" ? b.parentId : null;
  if (parentId && !folders.some((f) => f.id === parentId)) return NextResponse.json({ error: "That folder isn't there any more." }, { status: 400 });
  if (folderDepth(folders, parentId) >= LIMITS.folderDepth) return NextResponse.json({ error: `Folders can go ${LIMITS.folderDepth} deep.` }, { status: 400 });
  const f = await prisma.notebookFolder.create({ data: { studentId: me.id, name, parentId } });
  return NextResponse.json({ id: f.id });
}
