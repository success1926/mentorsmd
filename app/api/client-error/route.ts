import { NextResponse } from "next/server";
import { readBody } from "@/lib/body";
import { RATE_LIMITS, rateLimit } from "@/lib/rateLimit";
import { ipKey } from "@/lib/request";
import { sendToSentry, sentryEnabled } from "@/lib/sentry";

export const dynamic = "force-dynamic";

// Page errors from the browser (app/error.tsx, app/global-error.tsx),
// forwarded to Sentry. Anyone can call it, so it's rate limited per
// connection and only keeps four harmless things:
//   - the page address, without the query string, and with long codes in
//     it (private links, ids) replaced by ":id"
//   - the kind of error (e.g. "TypeError"), never its message, which can
//     contain things people typed
//   - Next's error digest (a short code that matches the server log)
//   - where in our own page code it happened (file, line and column)
// Does nothing when SENTRY_DSN isn't set.
function cleanPath(v: unknown) {
  if (typeof v !== "string" || !v.startsWith("/")) return "/";
  return (
    v
      .split(/[?#]/)[0]
      .split("/")
      .map((seg) => (seg.length >= 16 || /\d{4,}|@/.test(seg) ? ":id" : seg))
      .join("/")
      .slice(0, 200) || "/"
  );
}

const clean = (v: unknown, re: RegExp, max: number) => (typeof v === "string" && re.test(v) ? v.slice(0, max) : undefined);

export async function POST(req: Request) {
  const ok = NextResponse.json({ ok: true });
  if (!sentryEnabled()) return ok;
  const limit = await rateLimit(RATE_LIMITS.clientErrorPerIpHour, ipKey(req));
  if (!limit.ok) return ok;

  const body = await readBody(req);
  const path = cleanPath(body?.path);
  const name = clean(body?.name, /^[A-Za-z][A-Za-z0-9_]{0,40}$/, 40) || "Error";
  const digest = clean(body?.digest, /^[A-Za-z0-9_-]{1,40}$/, 40);
  const at = (Array.isArray(body?.at) ? body.at : []).slice(0, 6).filter((v: unknown) => typeof v === "string" && v.length <= 300 && /^\/_next\/static\/[\w\-.~%()[\]/@]+\.js:\d{1,7}:\d{1,7}$/.test(v));
  const where = body?.where === "global" ? "global" : "page";
  await sendToSentry("error", `Browser ${where} error: ${name} on ${path}`, undefined, { path, digest, where, at }, { source: "browser", path });
  return ok;
}
