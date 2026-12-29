import { NextResponse } from "next/server";
import { readBody } from "@/lib/body";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { STUDENT_PAUSED, minorPausedFor } from "@/lib/gate";
import { sendLive } from "@/lib/realtime";
import { folderAndInside, folderDepth, mentorAccessForStudent, studentFolders } from "@/lib/writing";
import { LIMITS } from "@/lib/writingRules";

const ids = (x: unknown): string[] => (Array.isArray(x) ? [...new Set(x.filter((v): v is string => typeof v === "string"))].slice(0, 500) : []);

// Several of the student's files and folders at once:
//   { action: "move", files, folders, to: folderId | null }
//   { action: "delete", files, folders }   a folder takes what's in it along
//   { action: "restore", files, folders }  puts back what "delete" removed
//   { action: "share", files, add: mentorIds, remove: mentorIds }
export async function POST(req: Request) {
  const me = await requireUser();
  if (me instanceof NextResponse) return me;
  if (me.role !== "BUYER") return NextResponse.json({ error: "Only the student can do that." }, { status: 403 });
  const b = await readBody(req);
  const files = ids(b.files), folderIds = ids(b.folders);
  const mine = { studentId: me.id };
  const say = async (docIds: string[], action: string, detail?: string | null) => {
    if (docIds.length) await prisma.writingEvent.createMany({ data: docIds.map((docId) => ({ docId, actorId: me.id, action, detail: detail ?? null })) });
  };
  const tellMentors = async (docIds: string[]) => {
    const shares = await prisma.writingShare.findMany({ where: { docId: { in: docIds } }, select: { mentorId: true }, distinct: ["mentorId"] });
    await sendLive(shares.map((s) => s.mentorId), "writing", docIds.length === 1 ? { docId: docIds[0] } : {});
  };

  if (b.action === "move") {
    const folders = await studentFolders(me.id);
    const to = typeof b.to === "string" ? b.to : null;
    if (to && !folders.some((f) => f.id === to)) return NextResponse.json({ error: "That folder isn't there any more." }, { status: 400 });
    for (const id of folderIds) {
      if (!folders.some((f) => f.id === id)) return NextResponse.json({ error: "That folder isn't there any more." }, { status: 400 });
      const inside = folderAndInside(folders, id);
      if (to && inside.includes(to)) return NextResponse.json({ error: "A folder can't go inside itself." }, { status: 400 });
      const height = Math.max(...inside.map((x) => folderDepth(folders, x))) - folderDepth(folders, id) + 1;
      if (folderDepth(folders, to) + height > LIMITS.folderDepth) return NextResponse.json({ error: `Folders can go ${LIMITS.folderDepth} deep.` }, { status: 400 });
    }
    const docs = await prisma.writingDoc.findMany({ where: { id: { in: files }, ...mine, deletedAt: null }, select: { id: true, updatedAt: true } });
    await prisma.$transaction([
      // updatedAt is set back, so moving a file doesn't make it look edited.
      ...docs.map((d) => prisma.writingDoc.update({ where: { id: d.id }, data: { folderId: to, updatedAt: d.updatedAt } })),
      prisma.notebookFolder.updateMany({ where: { id: { in: folderIds }, ...mine }, data: { parentId: to } }),
    ]);
    await say(docs.map((d) => d.id), "MOVED", folders.find((f) => f.id === to)?.name || "My Notebook");
    return NextResponse.json({ ok: true });
  }

  if (b.action === "delete") {
    const folders = await studentFolders(me.id);
    const inside = [...new Set(folderIds.filter((id) => folders.some((f) => f.id === id)).flatMap((id) => folderAndInside(folders, id)))];
    const docs = await prisma.writingDoc.findMany({ where: { ...mine, deletedAt: null, OR: [{ id: { in: files } }, { folderId: { in: inside } }] }, select: { id: true } });
    const docIds = docs.map((d) => d.id);
    const at = new Date();
    await prisma.$transaction([
      prisma.writingDoc.updateMany({ where: { id: { in: docIds } }, data: { deletedAt: at } }),
      prisma.notebookFolder.updateMany({ where: { id: { in: inside } }, data: { deletedAt: at } }),
      prisma.writingRequest.updateMany({ where: { docId: { in: docIds }, closedAt: null }, data: { closedAt: at } }),
      prisma.writingDoc.updateMany({ where: { id: { in: docIds }, status: "ASKED" }, data: { status: "DRAFTING" } }),
    ]);
    await say(docIds, "DELETED");
    await tellMentors(docIds);
    return NextResponse.json({ ok: true, files: docIds, folders: inside });
  }

  if (b.action === "restore") {
    const docs = await prisma.writingDoc.findMany({ where: { id: { in: files }, ...mine, deletedAt: { not: null } }, select: { id: true, folderId: true } });
    const all = await prisma.notebookFolder.findMany({ where: mine, select: { id: true, parentId: true, deletedAt: true } });
    // A file comes back with the folders above it, so it's where it was.
    const back = new Set(folderIds.filter((id) => all.some((f) => f.id === id)));
    for (const start of [...docs.map((d) => d.folderId), ...back]) {
      for (let at = start, n = 0; at && n < 20; n++) {
        const f = all.find((x) => x.id === at);
        if (f?.deletedAt) back.add(f.id);
        at = f?.parentId ?? null;
      }
    }
    await prisma.$transaction([
      prisma.writingDoc.updateMany({ where: { id: { in: docs.map((d) => d.id) } }, data: { deletedAt: null } }),
      prisma.notebookFolder.updateMany({ where: { id: { in: [...back] }, ...mine }, data: { deletedAt: null } }),
    ]);
    await say(docs.map((d) => d.id), "RESTORED");
    await tellMentors(docs.map((d) => d.id));
    return NextResponse.json({ ok: true });
  }

  if (b.action === "share") {
    const add = ids(b.add), remove = ids(b.remove);
    const access = await mentorAccessForStudent(me.id);
    // Paused (waiting for a parent's consent): they can stop sharing, not start.
    if (add.length && (await minorPausedFor(me.id))) return NextResponse.json({ error: STUDENT_PAUSED }, { status: 403 });
    if (add.some((id) => !access.has(id))) return NextResponse.json({ error: "You can only share with mentors you have an active package with." }, { status: 400 });
    const docs = await prisma.writingDoc.findMany({ where: { id: { in: files }, ...mine, deletedAt: null }, select: { id: true, status: true, shares: { select: { mentorId: true } } } });
    const names = new Map((await prisma.user.findMany({ where: { id: { in: [...add, ...remove] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
    const docIds = docs.map((d) => d.id);
    await prisma.writingShare.createMany({ data: docIds.flatMap((docId) => add.map((mentorId) => ({ docId, mentorId }))), skipDuplicates: true });
    if (remove.length) {
      await prisma.writingShare.deleteMany({ where: { docId: { in: docIds }, mentorId: { in: remove } } });
      await prisma.writingRequest.updateMany({ where: { docId: { in: docIds }, mentorId: { in: remove }, closedAt: null }, data: { closedAt: new Date() } });
      const asked = docs.filter((d) => d.status === "ASKED").map((d) => d.id);
      if (asked.length) {
        const open = await prisma.writingRequest.findMany({ where: { docId: { in: asked }, closedAt: null }, select: { docId: true } });
        await prisma.writingDoc.updateMany({ where: { id: { in: asked.filter((id) => !open.some((r) => r.docId === id)) } }, data: { status: "DRAFTING" } });
      }
    }
    for (const id of add) await say(docs.filter((d) => !d.shares.some((s) => s.mentorId === id)).map((d) => d.id), "SHARED", names.get(id));
    for (const id of remove) await say(docs.filter((d) => d.shares.some((s) => s.mentorId === id)).map((d) => d.id), "UNSHARED", names.get(id));
    await sendLive([...add, ...remove], "writing", docIds.length === 1 ? { docId: docIds[0] } : {});
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
