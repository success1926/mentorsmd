import { NextResponse } from "next/server";
import { readBody } from "@/lib/body";
import { headers } from "next/headers";
import { appSignInEnabled, bearerFrom } from "@/lib/appAuth";
import { cleanWebPath, issueWebPass } from "@/lib/appWeb";
import { RATE_LIMITS, rateLimit, tooMany } from "@/lib/rateLimit";
import { getSession, sessionUser } from "@/lib/session";

export const dynamic = "force-dynamic";

// The phone app asks for a one-time pass to open a website page signed in
// (lib/appWeb.ts). { path } -> { pass }. Only for the app's own access
// token: a website login can't make passes. Refusals tell the app to open
// the page in the normal browser, where the person signs in themselves.
export async function POST(req: Request) {
  if (!appSignInEnabled()) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!bearerFrom((await headers()).get("authorization"))) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  const session = await getSession();
  const me = sessionUser(session);
  const appSid = (session as { appSessionId?: unknown } | null)?.appSessionId;
  if (!me || typeof appSid !== "string") return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  if (me.role !== "BUYER" && me.role !== "SELLER") return NextResponse.json({ error: "Open this page on the website.", code: "USE_BROWSER" }, { status: 403 });

  const limit = await rateLimit(RATE_LIMITS.appWebPassPerHour, me.id);
  if (!limit.ok) return tooMany(limit.retryAfterSec, "Too many pages opened. Please try again later.");

  const body = await readBody(req);
  const path = cleanWebPath(body?.path);
  if (!path) return NextResponse.json({ error: "Open this page on the website.", code: "USE_BROWSER" }, { status: 400 });
  const pass = await issueWebPass(appSid, me.id, path);
  if (!pass) return NextResponse.json({ error: "Open this page on the website.", code: "USE_BROWSER" }, { status: 403 });
  return NextResponse.json({ pass }, { headers: { "Cache-Control": "no-store" } });
}
