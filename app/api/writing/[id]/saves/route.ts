import { NextResponse } from "next/server";
import { readBody } from "@/lib/body";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { sendLive } from "@/lib/realtime";
import { docForUser, logEvent, othersOn, saveContent } from "@/lib/writing";
import type { SheetData } from "@/lib/notebook/sheet";

export const dynamic = "force-dynamic";

async function load(id: string, draftId: string | null) {
  const me = await requireUser();
  if (me instanceof NextResponse) return me;
  const a = await docForUser(id, me);
  if (!a || !(a.viewer === "student" || a.canEdit)) return NextResponse.json({ error: "File not found" }, { status: 404 });
  const draft = await prisma.writingDraft.findFirst({ where: { docId: a.doc.id, ...(a.viewer === "student" && draftId ? { id: draftId } : { isMain: true }) } });
  if (!draft) return NextResponse.json({ error: "Draft not found" }, { status: 404 });
  return { me, a, draft };
}

// Earlier Versions of a draft (?draft=<id>), newest first, for everyone who
// can edit it.
export async function GET(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const x = await load(params.id, new URL(req.url).searchParams.get("draft"));
  if (x instanceof NextResponse) return x;
  const saves = await prisma.writingSave.findMany({ where: { draftId: x.draft.id }, orderBy: { createdAt: "desc" }, include: { by: { select: { name: true } } } });
  return NextResponse.json({ saves: saves.map((s) => ({ id: s.id, createdAt: s.createdAt, html: s.html, sheet: s.sheet, by: s.by?.name || null })) });
}

// Go back to one: { saveId }. What's there now is kept as a version too.
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const b = await readBody(req);
  const x = await load(params.id, typeof b.draftId === "string" ? b.draftId : null);
  if (x instanceof NextResponse) return x;
  if (!x.a.canEdit) return NextResponse.json({ error: "This essay is final. Reopen it first." }, { status: 403 });
  const save = await prisma.writingSave.findFirst({ where: { id: String(b.saveId || ""), draftId: x.draft.id } });
  if (!save) return NextResponse.json({ error: "That version isn't there any more." }, { status: 404 });
  await saveContent(x.a.doc.id, x.draft.id, x.me.id, save.sheet ? { sheet: save.sheet as SheetData } : { html: save.html }, null, { keep: true });
  await logEvent(x.a.doc.id, x.me.id, "OLD_VERSION");
  await sendLive(othersOn(x.a.doc, x.me.id), "writing", { docId: x.a.doc.id });
  return NextResponse.json({ ok: true });
}
