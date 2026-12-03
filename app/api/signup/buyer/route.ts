import { NextResponse } from "next/server";
import { readBody } from "@/lib/body";
import { isBot } from "@/lib/honeypot";
import { RATE_LIMITS, rateLimit, tooMany } from "@/lib/rateLimit";
import { clientIp, ipKey } from "@/lib/request";
import { RECAPTCHA_FAILED, verifyRecaptcha } from "@/lib/recaptcha";
import { createStudentAccount } from "@/lib/studentSignup";

// Students can sign up freely; this route is protected against bots by a
// hidden trap field, reCAPTCHA and per-IP limits. The rules and the account
// itself are in lib/studentSignup.ts (shared with the phone app).
export async function POST(req: Request) {
  const body = await readBody(req);

  // Bot filled in the hidden field: pretend it worked, create nothing.
  if (isBot(body)) return NextResponse.json({ ok: true });

  const ip = ipKey(req);
  for (const limit of [RATE_LIMITS.signupPerIpHour, RATE_LIMITS.signupPerIpDay]) {
    const r = await rateLimit(limit, ip);
    if (!r.ok) return tooMany(r.retryAfterSec, "Too many accounts were created from this connection. Please try again later.");
  }
  if (!(await verifyRecaptcha(body.recaptchaToken, "signup", clientIp(req)))) {
    return NextResponse.json({ error: RECAPTCHA_FAILED }, { status: 400 });
  }

  const r = await createStudentAccount(req, body);
  return NextResponse.json(r.body, { status: r.status });
}
