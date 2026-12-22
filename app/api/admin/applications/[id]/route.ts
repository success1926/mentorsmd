import { NextResponse } from "next/server";
import { readBody } from "@/lib/body";
import { adminCan, currentAdmin } from "@/lib/adminTeam";
import { prisma } from "@/lib/prisma";
import { checkInviteEmail, createAndSendInvite } from "@/lib/invites";
import { normalizeEmail } from "@/lib/validate";
import { logAdminAction } from "@/lib/adminLog";

// Admin actions on one application:
//   invite  - send the normal mentor invite to the applicant's email
//   decline - mark it declined (no email is sent)
//   reopen  - move a declined application back to Pending
export async function PATCH(req: Request, { params }: { params: { id: string } }) {
  const admin = await currentAdmin("applications");
  if (!admin) {
    return NextResponse.json({ error: "Admin access required" }, { status: 403 });
  }
  const adminId = admin.id;

  const { action } = (await readBody(req)) as { action?: string };
  const app = await prisma.mentorApplication.findUnique({ where: { id: params.id } });
  if (!app) return NextResponse.json({ error: "Application not found" }, { status: 404 });

  if (action === "decline" || action === "reopen") {
    const status = action === "decline" ? "DECLINED" : "PENDING";
    const updated = await prisma.mentorApplication.update({
      where: { id: app.id },
      data: { status, decidedAt: action === "decline" ? new Date() : null },
    });
    await logAdminAction({
      adminId,
      action: action === "decline" ? "APPLICATION_DECLINED" : "APPLICATION_REOPENED",
      summary: `${action === "decline" ? "Declined" : "Moved back to pending"} the mentor application from ${app.name}`,
      targetType: "APPLICATION",
      targetId: app.id,
    });
    return NextResponse.json({ application: updated });
  }

  if (action === "invite") {
    // Sending an invite is the "Mentor Invites" permission, as on Admin -> Mentors (QC Dec 22).
    if (!(await adminCan("mentors"))) return NextResponse.json({ error: "Sending invites needs the Mentor Invites part of Admin. Ask the Owner." }, { status: 403 });
    const email = normalizeEmail(app.email);
    if (!email) return NextResponse.json({ error: "This application's email isn't valid" }, { status: 400 });
    const check = await checkInviteEmail(email);
    if (check.problem) return NextResponse.json({ error: check.problem }, { status: 400 });

    // Claim it first so a double-click can't send two invites.
    const claim = await prisma.mentorApplication.updateMany({
      where: { id: app.id, status: { not: "INVITED" } },
      data: { status: "INVITED", decidedAt: new Date() },
    });
    if (claim.count === 0) return NextResponse.json({ error: "This applicant was already invited" }, { status: 409 });

    let result;
    try {
      result = await createAndSendInvite(email, adminId);
    } catch (err) {
      console.error("Invite from application failed:", err);
      await prisma.mentorApplication.update({ where: { id: app.id }, data: { status: app.status, decidedAt: app.decidedAt } });
      return NextResponse.json({ error: "Couldn't create the invite. Try again." }, { status: 500 });
    }
    const updated = await prisma.mentorApplication.update({ where: { id: app.id }, data: { inviteId: result.invite.id } });
    return NextResponse.json({ application: updated, emailSent: result.emailSent, student: check.student, warning: "warning" in result ? result.warning : undefined, link: "link" in result ? result.link : undefined });
  }

  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
