import { NextResponse } from "next/server";
import { currentAdmin } from "@/lib/adminTeam";
import { docForUser, docPayload } from "@/lib/writing";

export const dynamic = "force-dynamic";

// One document for Admin -> Student writing: every draft, every mentor's
// comments and the full History. Read-only.
export async function GET(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const admin = await currentAdmin("writing");
  if (!admin) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  const a = await docForUser(params.id, { id: admin.id, role: "ADMIN" }, true);
  if (!a) return NextResponse.json({ error: "Document not found" }, { status: 404 });
  return NextResponse.json({ ...(await docPayload(a, admin.id)), hoursLeft: {}, shareable: [] });
}
