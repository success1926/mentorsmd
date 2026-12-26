import { NextResponse } from "next/server";
import { readBody } from "@/lib/body";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { cleanHtml, docForUser, logEvent } from "@/lib/writing";
import { LIMITS } from "@/lib/writingRules";

// Save a draft's text ({ html }), rename it ({ name }) or make it the
// ★ main draft ({ isMain: true }), the one mentors and comments see.
export async function PATCH(req: Request, props: { params: Promise<{ id: string; draftId: string }> }) {
  const params = await props.params;
  const me = await requireUser();
  if (me instanceof NextResponse) return me;
  const a = await docForUser(params.id, me);
  if (!a || a.viewer !== "student") return NextResponse.json({ error: "Document not found" }, { status: 404 });
  const draft = await prisma.writingDraft.findFirst({ where: { id: params.draftId, docId: a.doc.id } });
  if (!draft) return NextResponse.json({ error: "Draft not found" }, { status: 404 });
  const b = await readBody(req);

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
  // "base" is when the copy being edited was last saved. If the draft was
  // saved since then (another tab or device), nothing is overwritten.
  const base = data.html !== undefined && typeof b.base === "string" ? new Date(b.base) : null;
  if (base && !isNaN(base.getTime())) {
    const claim = await prisma.writingDraft.updateMany({ where: { id: draft.id, updatedAt: base }, data });
    if (!claim.count) {
      const now = await prisma.writingDraft.findUnique({ where: { id: draft.id }, select: { html: true, updatedAt: true } });
      // The same words were already saved (a save that was sent twice).
      if (now && now.html === data.html) return NextResponse.json({ ok: true, updatedAt: now.updatedAt });
      return NextResponse.json({ error: "This draft was changed in another tab or on another device.", code: "NEWER" }, { status: 409 });
    }
  } else await prisma.writingDraft.update({ where: { id: draft.id }, data });
  const saved = await prisma.writingDraft.findUniqueOrThrow({ where: { id: draft.id }, select: { updatedAt: true } });
  await prisma.writingDoc.update({ where: { id: a.doc.id }, data: { updatedAt: new Date() } });
  return NextResponse.json({ ok: true, updatedAt: saved.updatedAt });
}

export async function DELETE(_req: Request, props: { params: Promise<{ id: string; draftId: string }> }) {
  const params = await props.params;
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
