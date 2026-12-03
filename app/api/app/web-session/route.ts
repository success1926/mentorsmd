import { NextResponse } from "next/server";
import { appSignInEnabled } from "@/lib/appAuth";
import { WEB_PASS_HEADER, redeemWebPass, webSessionCookie } from "@/lib/appWeb";
import { RATE_LIMITS, rateLimit } from "@/lib/rateLimit";
import { ipKey } from "@/lib/request";

export const dynamic = "force-dynamic";

const SAFE = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };
const sorry = () =>
  new NextResponse(
    `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>MentorsMD</title><p style="font:17px -apple-system,sans-serif;padding:40px 24px;text-align:center">We couldn’t open this page. Close it and try again.</p>`,
    { status: 401, headers: { ...SAFE, "Content-Type": "text/html; charset=utf-8" } }
  );

// The app's private web view uses its one-time pass here (lib/appWeb.ts).
// The pass comes in a header, never in the address. Sets the login cookie
// and goes to the page the pass was made for.
export async function GET(req: Request) {
  if (!appSignInEnabled()) return sorry();
  const pass = req.headers.get(WEB_PASS_HEADER);
  // Only a page being opened, not a script or an embed on some page.
  const mode = req.headers.get("sec-fetch-mode");
  const site = req.headers.get("sec-fetch-site");
  const dest = req.headers.get("sec-fetch-dest");
  if (!pass || req.headers.get("origin") || (mode && mode !== "navigate") || (dest && dest !== "document") || (site && site !== "none")) return sorry();
  const limit = await rateLimit(RATE_LIMITS.appWebSessionPerIp, ipKey(req));
  if (!limit.ok) return sorry();
  const r = await redeemWebPass(pass);
  if (!r) return sorry();
  const cookie = await webSessionCookie(r.user, r.appSid);
  // A relative address, so it can only be this site.
  const res = new NextResponse(null, { status: 303, headers: { ...SAFE, Location: r.path } });
  res.cookies.set(cookie.name, cookie.value, cookie.options);
  return res;
}
