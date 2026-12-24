import { NextResponse } from "next/server";
import { readBody } from "@/lib/body";
// Demo accounts are left out (lib/demo.ts).
import { realOnly as prisma } from "@/lib/realOnly";
import { currentAdmin } from "@/lib/adminTeam";
import { changeParent, cleanParentInfo, resendParentConsent } from "@/lib/minors";
import { logAdminAction } from "@/lib/adminLog";

export const dynamic = "force-dynamic";

// Admin -> Under 18 (#113): students aged 13-17 (and those who have
// turned 18), with every parent consent request and its signature record.
export async function GET() {
  const admin = await currentAdmin("minors");
  if (!admin) return NextResponse.json({ error: "Admin access required" }, { status: 403 });
  const users = await prisma.user.findMany({
    where: { OR: [{ minorStatus: { not: null } }, { becameAdultAt: { not: null } }, { parentConsents: { some: {} } }] },
    orderBy: { createdAt: "desc" },
    take: 500,
    select: {
      id: true, name: true, email: true, createdAt: true, dateOfBirth: true, minorStatus: true, becameAdultAt: true, profileStatus: true,
      _count: { select: { buyerOrders: { where: { status: { notIn: ["PENDING_PAYMENT", "CANCELLED"] } } } } },
      parentConsents: {
        orderBy: { createdAt: "desc" },
        select: {
          id: true, createdAt: true, status: true, parentName: true, parentEmail: true, parentPhone: true, expiresAt: true, lastSentAt: true,
          remindersSent: true, consentedAt: true, signatureName: true, ip: true, userAgent: true, termsVersion: true, consentFormVersion: true, withdrawnAt: true,
        },
      },
    },
  });
  return NextResponse.json({ users });
}

// { action: "resend", userId }: email the parent a fresh consent link.
// { action: "change", userId, parentName, parentEmail, parentPhone, reason }:
// put a different parent or guardian on file and email them a link.
export async function POST(req: Request) {
  const admin = await currentAdmin("minors");
  if (!admin) return NextResponse.json({ error: "Admin access required" }, { status: 403 });
  const body = await readBody(req);
  if ((body.action !== "resend" && body.action !== "change") || typeof body.userId !== "string") return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  const user = await prisma.user.findUnique({ where: { id: body.userId }, select: { id: true, name: true, email: true, minorStatus: true } });
  if (body.action === "change") {
    if (!user?.minorStatus) return NextResponse.json({ error: "This student isn't under 18 any more" }, { status: 400 });
    const parent = cleanParentInfo(body, user.email);
    // The form's messages are written to the student; here the team reads them.
    if ("error" in parent) return NextResponse.json({ error: parent.error.replace(/\byour\b/g, "the").replace(/^Your\b/, "The").replace("from yours", "from the student's") }, { status: 400 });
    const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 500) : "";
    if (!reason) return NextResponse.json({ error: "Add a reason" }, { status: 400 });
    const r = await changeParent(user, parent, reason, admin.id);
    if ("error" in r) return NextResponse.json({ error: r.error }, { status: 400 });
    return NextResponse.json({ ok: true, emailSent: r.emailSent });
  }
  if (!user?.minorStatus || user.minorStatus === "CONSENTED") return NextResponse.json({ error: "This student doesn't need a consent request" }, { status: 400 });
  const r = await resendParentConsent(user);
  if ("error" in r) return NextResponse.json({ error: r.error }, { status: 400 });
  await logAdminAction({ adminId: admin.id, action: "MINOR_CONSENT_RESENT", summary: `Re-sent the parent consent link for ${user.name}`, targetType: "USER", targetId: user.id, targetUserId: user.id });
  return NextResponse.json({ ok: true, emailSent: r.emailSent });
}
