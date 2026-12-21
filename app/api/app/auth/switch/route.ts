import { NextResponse } from "next/server";
import { readBody } from "@/lib/body";
import { appSignInEnabled, makeChallenge, switchAppSession } from "@/lib/appAuth";
import { maskEmail } from "@/lib/twoStep";
import { getSession, sessionUser } from "@/lib/session";
import { isSideRole } from "@/lib/sides";

export const dynamic = "force-dynamic";

// The phone app's "Switch to Mentor" / "Switch to Student" (lib/sides.ts).
// Signed in with the access token. { role: "SELLER" | "BUYER" } answers like
// /api/app/auth/login: { status: "signed-in", ...tokens } (the old tokens
// stop working), or { status: "needs-code", challenge, ... }.
export async function POST(req: Request) {
  if (!appSignInEnabled()) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const session = await getSession();
  const me = sessionUser(session);
  const sid = (session as { appSessionId?: string } | null)?.appSessionId;
  if (!me || !sid || !isSideRole(me.role)) return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  const { role } = await readBody(req);
  const r = isSideRole(role) ? await switchAppSession(sid, me.id, role) : null;
  if (!r) return NextResponse.json({ error: "That account isn't available." }, { status: 404 });
  if ("needsCode" in r) {
    const totp = r.needsCode.twoFactorMethod === "TOTP";
    return NextResponse.json({
      status: "needs-code",
      challenge: await makeChallenge(r.needsCode.id, r.platform, r.deviceName),
      method: totp ? "TOTP" : "EMAIL",
      canUseApp: totp,
      email: maskEmail(r.needsCode.email),
    });
  }
  return NextResponse.json({ status: "signed-in", ...r });
}
