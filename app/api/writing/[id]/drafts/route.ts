import { NextResponse } from "next/server";
import { readBody } from "@/lib/body";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { cleanHtml, docForUser, logEvent, textToHtml } from "@/lib/writing";
import { LIMITS } from "@/lib/writingRules";

// A new draft: a copy of { fromDraftId } (or blank / { text } / { html },
// e.g. pasted or uploaded). The student's only.
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = await requireUser();
  if (me instanceof NextResponse) return me;
  const a = await docForUser(params.id, me);
  if (!a || a.viewer !== "student") return NextResponse.json({ error: "File not found" }, { status: 404 });
  if (a.doc.type !== "ESSAY") return NextResponse.json({ error: "Only essays have drafts." }, { status: 400 });
  if (!a.canEdit) return NextResponse.json({ error: "This is marked final. Reopen it to add drafts." }, { status: 400 });
  const b = await readBody(req);
  const drafts = await prisma.writingDraft.findMany({ where: { docId: a.doc.id }, select: { id: true, html: true, name: true } });
  if (drafts.length >= LIMITS.draftsPerDoc) return NextResponse.json({ error: `A document can have up to ${LIMITS.draftsPerDoc} drafts. Delete an old one first.` }, { status: 400 });
  let html = "";
  if (typeof b.fromDraftId === "string") html = drafts.find((d) => d.id === b.fromDraftId)?.html ?? "";
  else if (typeof b.html === "string") html = cleanHtml(b.html);
  else if (typeof b.text === "string") html = textToHtml(b.text);
  if (html.length > LIMITS.html) return NextResponse.json({ error: "That's too long to save." }, { status: 400 });
  // "Draft N", one past the highest number used so far.
  const n = Math.max(0, ...drafts.map((d) => Number(/^Draft (\d+)$/.exec(d.name)?.[1] || 0))) + 1;
  const name = typeof b.name === "string" && b.name.trim() ? b.name.trim().slice(0, LIMITS.draftName) : `Draft ${n}`;
  const draft = await prisma.writingDraft.create({ data: { docId: a.doc.id, name, html, isMain: drafts.length === 0 } });
  await prisma.writingDoc.update({ where: { id: a.doc.id }, data: { updatedAt: new Date() } });
  await logEvent(a.doc.id, me.id, "DRAFT_ADDED", name);
  return NextResponse.json({ id: draft.id });
}
