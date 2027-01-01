import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { currentAdmin } from "@/lib/adminTeam";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { siteUrl } from "@/lib/siteUrl";
import { docForUser } from "@/lib/writing";
import { htmlToDocx, sheetToXlsx } from "@/lib/notebook/export";
import { type SheetData, shownRows, tabsOf } from "@/lib/notebook/sheet";

export const dynamic = "force-dynamic";

const TYPES: Record<string, string> = {
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  csv: "text/csv; charset=utf-8",
};
const LINK_MS = 5 * 60_000;
const sign = (id: string, format: string, userId: string, until: string, draft: string, tab: string) =>
  crypto.createHmac("sha256", `${process.env.NEXTAUTH_SECRET}:notebook-file`).update([id, format, userId, until, draft, tab].join(":")).digest("hex");
// A cell that starts like a formula is written as text, so opening the file never runs anything.
const cell = (t: string) => `"${(/^[=+\-@\t\r]/.test(t) && !/^-?[\d.,]+%?$/.test(t) ? `'${t}` : t).replace(/"/g, '""')}"`;

// Download a Notebook file: Word (docx) for documents and essays, Excel
// (xlsx) or CSV for sheets. What the person can read, they can download
// (an essay's main draft; the student may ask for ?draft=<id>). A CSV holds one
// tab: the first, or ?tab=<its place, from 0>.
// ?link=1 (the phone app) answers { url } instead: the same file at an
// address that works without a login for five minutes.
export async function GET(req: Request, props: { params: Promise<{ id: string; format: string }> }) {
  const { id, format } = await props.params;
  const q = new URL(req.url).searchParams;
  if (!Object.hasOwn(TYPES, format)) return NextResponse.json({ error: "File not found" }, { status: 404 });

  let who: { id: string; role: string };
  const [u, until, key, draftId, tab] = [q.get("u") || "", q.get("until") || "", q.get("k") || "", q.get("draft") || "", q.get("tab") || ""];
  if (key) {
    const want = sign(id, format, u, until, draftId, tab);
    if (key.length !== want.length || !crypto.timingSafeEqual(Buffer.from(key), Buffer.from(want)) || !(Number(until) > Date.now())) return NextResponse.json({ error: "This link has run out. Open the file again from the app." }, { status: 403 });
    const user = await prisma.user.findUnique({ where: { id: u }, select: { id: true, role: true, deletedAt: true } });
    if (!user || user.deletedAt) return NextResponse.json({ error: "File not found" }, { status: 404 });
    who = user;
  } else {
    const me = await requireUser();
    if (me instanceof NextResponse) return me;
    who = me;
  }
  const a = await docForUser(id, who, who.role === "ADMIN" && !!(await currentAdmin("writing")));
  if (!a) return NextResponse.json({ error: "File not found" }, { status: 404 });
  if ((a.doc.type === "SHEET") === (format === "docx")) return NextResponse.json({ error: "File not found" }, { status: 404 });

  if (q.get("link")) {
    const t = String(Date.now() + LINK_MS);
    return NextResponse.json({ url: `${siteUrl()}/api/files/notebook/${id}/${format}?${new URLSearchParams({ u: who.id, until: t, ...(draftId ? { draft: draftId } : {}), ...(tab ? { tab } : {}), k: sign(id, format, who.id, t, draftId, tab) })}` });
  }

  const wanted = a.viewer === "student" || a.viewer === "admin" ? draftId : "";
  const draft = await prisma.writingDraft.findFirst({ where: { docId: id, ...(wanted ? { id: wanted } : { isMain: true }) } });
  if (!draft) return NextResponse.json({ error: "File not found" }, { status: 404 });
  const grid = (draft.sheet as SheetData | null) ?? { cols: [""], rows: [] };
  const body = format === "docx" ? await htmlToDocx(a.doc.title, draft.html) : format === "xlsx" ? await sheetToXlsx(a.doc.title, grid) : Buffer.from("\ufeff" + shownRows((tabsOf(grid)[Number(tab)] ?? tabsOf(grid)[0]!).grid).map((r) => r.map(cell).join(",")).join("\r\n"));
  const name = a.doc.title.replace(/[^\w\s().,-]/g, "").trim().slice(0, 80) || "File";
  return new NextResponse(new Uint8Array(body), {
    headers: {
      "Content-Type": TYPES[format],
      "Content-Disposition": `attachment; filename="${name}.${format}"; filename*=UTF-8''${encodeURIComponent(Array.from(a.doc.title).slice(0, 80).join(""))}.${format}`,
      "Cache-Control": "private, no-store",
    },
  });
}
