import { NextResponse } from "next/server";
import { currentAdmin } from "@/lib/adminTeam";
import { readBody } from "@/lib/body";
import { removeReview, restoreReview } from "@/lib/reviewModeration";

// Take a review off the site or put it back:
//   { action: "REMOVE", reason } | { action: "RESTORE" }
export async function PATCH(req: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const admin = await currentAdmin("flags");
  if (!admin) return NextResponse.json({ error: "Admin access required" }, { status: 403 });
  const { action, reason } = await readBody(req);
  if (action !== "REMOVE" && action !== "RESTORE") return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  const result = action === "REMOVE" ? await removeReview(id, admin.id, typeof reason === "string" ? reason : "") : await restoreReview(id, admin.id);
  if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ ok: true });
}
