import { NextResponse } from "next/server";
import { attestMode, checkLoginAttest } from "@/lib/appAttest";
import { appSignInEnabled, cleanPlatform } from "@/lib/appAuth";
import { isBot } from "@/lib/honeypot";
import { RATE_LIMITS, rateLimit, tooMany } from "@/lib/rateLimit";
import { ipKey } from "@/lib/request";
import { createStudentAccount } from "@/lib/studentSignup";
import { normalizeEmail } from "@/lib/validate";

export const dynamic = "force-dynamic";

// Student sign-up in the phone app (Dec 2026): the website's form
// (/api/signup/buyer) with the phone's proof in place of reCAPTCHA.
//   { name, email, password, dateOfBirth: "YYYY-MM-DD", agreed: true,
//     parentName?, parentEmail?, parentPhone?, timeZone?,
//     platform: "IOS" | "ANDROID", attest?: as in /api/app/auth/login }
// Answers { id, email, name, minor } or { error, code? }. It doesn't sign
// in: the app then calls /api/app/auth/login with the new password.
// Same limits, rules, emails and records as the website. The one
// difference from app sign-in: on the live site a phone that can't prove
// itself is sent to the website (code USE_WEBSITE), even while
// APP_ANDROID_ALLOW_UNVERIFIED lets Android test installs sign in, because
// that would let a script make accounts with no bot check at all.
export async function POST(req: Request) {
  if (!appSignInEnabled()) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Enter your name, email and password." }, { status: 400 });
  if (isBot(body)) return NextResponse.json({ ok: true });
  const platform = cleanPlatform(body.platform);
  if (!platform) return NextResponse.json({ error: "Update the app to sign up." }, { status: 400 });

  const ip = ipKey(req);
  for (const limit of [RATE_LIMITS.signupPerIpHour, RATE_LIMITS.signupPerIpDay]) {
    const r = await rateLimit(limit, ip);
    if (!r.ok) return tooMany(r.retryAfterSec, "Too many accounts were created from this connection. Please try again later.");
  }

  const email = normalizeEmail(body.email);
  if (!email) return NextResponse.json({ error: "Enter a valid email address" }, { status: 400 });
  if (process.env.VERCEL_ENV === "production" && attestMode(platform) === "optional") {
    return NextResponse.json({ error: "Please create your account on mentorsmd.com, then log in here.", code: "USE_WEBSITE" }, { status: 403 });
  }
  const attest = await checkLoginAttest(platform, email, body.attest);
  if ("code" in attest) return NextResponse.json({ error: attest.error, code: attest.code }, { status: attest.status });

  const r = await createStudentAccount(req, body, "app");
  return NextResponse.json(r.body, { status: r.status });
}
