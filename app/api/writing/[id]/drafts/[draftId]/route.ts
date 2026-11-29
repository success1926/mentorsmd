import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { cleanHtml, docForUser, logEvent } from "@/lib/writing";
import { LIMITS } from "@/lib/writingRules";

// Save a draft's text ({ html }), rename it ({ name }) or make it the
// ★ main draft ({ isMain: true }), the one mentors and comments see.
export async function PATCH(req: Request, { params }: { params: { id: string; draftId: string } }) {
  const me = await requireUser();
  if (me instanceof NextResponse) return me;
  const a = await docForUser(params.id, me);
  if (!a || a.viewer !== "student") return NextResponse.json({ error: "Document not found" }, { status: 404 });
  const draft = await prisma.writingDraft.findFirst({ where: { id: params.draftId, docId: a.doc.id } });
  if (!draft) return NextResponse.json({ error: "Draft not found" }, { status: 404 });
  const b = await req.json().catch(() => ({}));

  if (b.isMain === true) {
    if (!draft.isMain) {
      await prisma.$transaction([
        prisma.writingDraft.updateMany({ where: { docId: a.doc.id }, data: { isMain: false } }),
        prisma.writingDraft.update({ where: { id: draft.id }, data: { isMain: true } }),
        prisma.writingDoc.update({ where: { id: a.doc.id }, data: { updatedAt: new Date() } }),
      ]);
      await logEvent(a.doc.id, me.id, "MAIN_DRAFT", draft.name);
    }
    return NextResponse.json({ ok: true });
  }

  const data: { html?: string; name?: string } = {};
  if (typeof b.html === "string") {
    if (!a.canEdit) return NextResponse.json({ error: "This document is final. Reopen it to keep editing." }, { status: 400 });
    const html = cleanHtml(b.html);
    if (html.length > LIMITS.html) return NextResponse.json({ error: "That's too long to save." }, { status: 400 });
    data.html = html;
  }
  if (typeof b.name === "string" && b.name.trim()) data.name = b.name.trim().slice(0, LIMITS.draftName);
  if (!Object.keys(data).length) return NextResponse.json({ error: "Nothing to save." }, { status: 400 });
  const saved = await prisma.writingDraft.update({ where: { id: draft.id }, data });
  await prisma.writingDoc.update({ where: { id: a.doc.id }, data: { updatedAt: new Date() } });
  return NextResponse.json({ ok: true, updatedAt: saved.updatedAt });
}

export async function DELETE(_req: Request, { params }: { params: { id: string; draftId: string } }) {
  const me = await requireUser();
  if (me instanceof NextResponse) return me;
  const a = await docForUser(params.id, me);
  if (!a || a.viewer !== "student") return NextResponse.json({ error: "Document not found" }, { status: 404 });
  const draft = await prisma.writingDraft.findFirst({ where: { id: params.draftId, docId: a.doc.id } });
  if (!draft) return NextResponse.json({ error: "Draft not found" }, { status: 404 });
  if (draft.isMain) return NextResponse.json({ error: "Pick another main draft before deleting this one." }, { status: 400 });
  await prisma.writingDraft.delete({ where: { id: draft.id } });
  return NextResponse.json({ ok: true });
}
