import { NextResponse } from "next/server";
import { readBody } from "@/lib/body";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { sendLive } from "@/lib/realtime";
import { cleanHtml, docForUser, logEvent, noFile, othersOn, saveBlock, saveContent, sharedNow } from "@/lib/writing";
import { flagAdded } from "@/lib/writingCheck";
import { runAfterResponse } from "@/lib/request";
import { NB_SHEET_MAX, type SheetData, saveSheet, sheetProblem } from "@/lib/notebook/sheet";
import { LIMITS } from "@/lib/writingRules";

const NEWER = { error: "This changed in another window.", code: "NEWER" };

// Save the words ({ html, version }) or a sheet ({ sheet, version }): the
// student, or a mentor on a sheet that's shared with them or their shared notes.
// `version` is the one they started from; if someone saved since, nothing is
// overwritten (409 NEWER), unless { keep: "mine" }, which saves over it and
// puts the other copy in Earlier Versions. The student also renames a draft
// ({ name }) and picks the main one ({ isMain: true }), which mentors see.
export async function PATCH(req: Request, props: { params: Promise<{ id: string; draftId: string }> }) {
  const params = await props.params;
  const me = await requireUser();
  if (me instanceof NextResponse) return me;
  const a = await docForUser(params.id, me);
  if (!a) return noFile(params.id, me);
  const draft = await prisma.writingDraft.findFirst({ where: { id: params.draftId, docId: a.doc.id, ...(a.viewer === "student" ? {} : { isMain: true }) } });
  if (!draft) return NextResponse.json({ error: "Draft not found" }, { status: 404 });
  const b = await readBody(req);

  if (b.html !== undefined || b.sheet !== undefined) {
    if (!a.canEdit) return NextResponse.json({ error: a.viewer === "mentor" ? "Only the student can change the words. You can comment on it." : "This essay is final. Reopen it to keep editing." }, { status: 403 });
    const mentors = await sharedNow(a.doc);
    const blocked = await saveBlock(a, me.id, mentors);
    if (blocked) return NextResponse.json({ error: blocked }, { status: 403 });
    const isSheet = a.doc.type === "SHEET";
    if (isSheet ? !b.sheet : typeof b.html !== "string") return NextResponse.json({ error: "Nothing to save." }, { status: 400 });
    const problem = isSheet ? sheetProblem(b.sheet) : null;
    if (problem) return NextResponse.json({ error: problem }, { status: 400 });
    const content = isSheet ? { sheet: saveSheet(b.sheet, NB_SHEET_MAX, (draft.sheet as SheetData | null) ?? undefined) } : { html: cleanHtml(b.html) };
    if (content.html && content.html.length > LIMITS.html) return NextResponse.json({ error: "That's too long to save." }, { status: 400 });
    let version: number | null = Number.isInteger(b.version) ? b.version : null;
    // Older phone apps send when their copy was saved instead of a version.
    if (version === null && typeof b.base === "string") version = Math.abs(new Date(b.base).getTime() - draft.updatedAt.getTime()) < 5 ? draft.version : -1;
    const keepMine = b.keep === "mine";
    const saved = await saveContent(a.doc.id, draft.id, me.id, content, keepMine ? null : version, { keep: keepMine });
    if (!saved) return NextResponse.json({ error: "Draft not found" }, { status: 404 });
    if ("clash" in saved) return NextResponse.json(NEWER, { status: 409 });
    if (saved.version !== draft.version) {
      runAfterResponse(() => flagAdded(a.doc, me.id, mentors, { html: draft.html, sheet: draft.sheet as SheetData | null }, content));
      const recent = await prisma.writingEvent.count({ where: { docId: a.doc.id, actorId: me.id, action: "EDITED", createdAt: { gte: new Date(Date.now() - 3600_000) } } });
      if (!recent) await logEvent(a.doc.id, me.id, "EDITED", a.doc.type === "ESSAY" ? draft.name : null);
      if (draft.isMain) await sendLive(othersOn(a.doc, me.id), "writing", { docId: a.doc.id });
    }
    return NextResponse.json({ ok: true, version: saved.version, updatedAt: saved.updatedAt });
  }

  if (a.viewer !== "student") return NextResponse.json({ error: "Only the student can do that." }, { status: 403 });
  if (b.isMain === true) {
    if (!draft.isMain) {
      const blocked = await saveBlock(a, me.id, await sharedNow(a.doc));
      if (blocked) return NextResponse.json({ error: blocked }, { status: 403 });
      await prisma.$transaction([
        prisma.writingDraft.updateMany({ where: { docId: a.doc.id }, data: { isMain: false } }),
        prisma.writingDraft.update({ where: { id: draft.id }, data: { isMain: true } }),
        prisma.writingDoc.update({ where: { id: a.doc.id }, data: { updatedAt: new Date() } }),
      ]);
      await logEvent(a.doc.id, me.id, "MAIN_DRAFT", draft.name);
    }
    return NextResponse.json({ ok: true });
  }

  const name = typeof b.name === "string" ? b.name.trim().slice(0, LIMITS.draftName) : "";
  if (!name) return NextResponse.json({ error: "Nothing to save." }, { status: 400 });
  await prisma.writingDraft.update({ where: { id: draft.id }, data: { name } });
  return NextResponse.json({ ok: true });
}

export async function DELETE(_req: Request, props: { params: Promise<{ id: string; draftId: string }> }) {
  const params = await props.params;
  const me = await requireUser();
  if (me instanceof NextResponse) return me;
  const a = await docForUser(params.id, me);
  if (!a || a.viewer !== "student") return NextResponse.json({ error: "File not found" }, { status: 404 });
  const draft = await prisma.writingDraft.findFirst({ where: { id: params.draftId, docId: a.doc.id } });
  if (!draft) return NextResponse.json({ error: "Draft not found" }, { status: 404 });
  if (draft.isMain) return NextResponse.json({ error: "Pick another main draft before deleting this one." }, { status: 400 });
  await prisma.writingDraft.delete({ where: { id: draft.id } });
  return NextResponse.json({ ok: true });
}
