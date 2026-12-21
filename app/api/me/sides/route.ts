import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { readBody } from "@/lib/body";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/session";
import { addSide } from "@/lib/sides";
import { ADULT_AGE, ageOn, parseDob, requiredKindsFor } from "@/lib/legalKinds";
import { recordAcceptances, requestMeta } from "@/lib/legal";
import { recordSignup } from "@/lib/activity";

export const dynamic = "force-dynamic";

// A mentor adds a student side to their login (Settings, lib/sides.ts), with
// the same questions as signing up: { dateOfBirth, agreed }.
// There is no way to add a mentor side here: that takes an invite
// (app/api/signup/seller).
export async function POST(req: Request) {
  const me = await requireRole("SELLER");
  if (me instanceof NextResponse) return me;
  const body = await readBody(req);
  if (body.agreed !== true) return NextResponse.json({ error: "Please agree to the Terms of Service, Privacy Policy and Community Guidelines" }, { status: 400 });
  const dob = parseDob(body.dateOfBirth);
  if (!dob) return NextResponse.json({ error: "Enter your date of birth" }, { status: 400 });
  if (ageOn(dob) < ADULT_AGE) return NextResponse.json({ error: "Mentors must be 18 or over. Check the date, or contact us." }, { status: 400 });

  const mentor = await prisma.user.findUnique({ where: { id: me.id }, select: { name: true, timeZone: true, emailVerified: true, safetyHoldAt: true, linkedUserId: true } });
  if (!mentor) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  if (mentor.linkedUserId) return NextResponse.json({ error: "You already have a student account." }, { status: 409 });
  if (mentor.safetyHoldAt) return NextResponse.json({ error: "Your account is paused while our team reviews it." }, { status: 403 });

  try {
    const user = await prisma.$transaction((tx) =>
      addSide(tx, me.id, "BUYER", { name: mentor.name, timeZone: mentor.timeZone, emailVerified: mentor.emailVerified ?? new Date(), dateOfBirth: dob, signupSource: "mentor" })
    );
    await recordSignup(user.id, req.headers.get("cookie"), user.signupSource);
    await recordAcceptances(user, requiredKindsFor("BUYER"), "SIGNUP", requestMeta(req)).catch((err) => console.error("Couldn't record the signup agreement:", err));
    return NextResponse.json({ ok: true });
  } catch (err: any) {
    if (err?.message === "ALREADY_LINKED" || (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002")) {
      return NextResponse.json({ error: "You already have a student account." }, { status: 409 });
    }
    throw err;
  }
}
