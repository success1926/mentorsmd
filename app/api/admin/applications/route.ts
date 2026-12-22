import { NextResponse } from "next/server";
import { currentAdmin } from "@/lib/adminTeam";
import { prisma } from "@/lib/prisma";
import { withInviteAgain } from "@/lib/invites";

// Admin -> Applications: every mentor application, newest first.
export async function GET() {
  const admin = await currentAdmin("applications");
  if (!admin) {
    return NextResponse.json({ error: "Admin access required" }, { status: 403 });
  }

  const applications = await prisma.mentorApplication.findMany({
    orderBy: { createdAt: "desc" },
    take: 300,
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      medicalSchool: true,
      undergradSchool: true,
      trainingStage: true,
      residency: true,
      blurb: true,
      resumeUrl: true,
      resumeName: true,
      status: true,
      createdAt: true,
      decidedAt: true,
      inviteId: true,
    },
  });
  return NextResponse.json({ applications: await withInviteAgain(applications) });
}
