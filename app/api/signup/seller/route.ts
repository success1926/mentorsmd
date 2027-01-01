import { NextResponse } from "next/server";
import { readBody } from "@/lib/body";
import bcrypt from "bcrypt";
import { prisma } from "@/lib/prisma";
import { LIMITS, isNonEmptyString, normalizeEmail, isValidNewPassword, PASSWORD_RULE } from "@/lib/validate";
import { isValidTimeZone } from "@/lib/tz";
import { isBot } from "@/lib/honeypot";
import { RATE_LIMITS, rateLimit, tooMany } from "@/lib/rateLimit";
import { clientIp, ipKey } from "@/lib/request";
import { RECAPTCHA_FAILED, verifyRecaptcha } from "@/lib/recaptcha";
import { RESERVED_NAME_ERROR, isReservedName } from "@/lib/reservedNames";
import { acceptedAgreement } from "@/lib/agreement";
import { mentorAgreementLabel, recordAcceptances, recordOnsiteRules, requestMeta } from "@/lib/legal";
import { requiredKindsFor } from "@/lib/legalKinds";
import { recordSignup, signupAttribution } from "@/lib/activity";
import { applicationSchoolsForInvite } from "@/lib/applications";
import { UNDERGRAD_SCHOOL_MAX } from "@/lib/options";
import { normalizeMedicalSchool } from "@/lib/medicalSchools";
import { checkInviteEmail } from "@/lib/invites";
import { getSession, sessionUser } from "@/lib/session";
import { addSide } from "@/lib/sides";
import { checkText } from "@/lib/moderation";
import { createFlagsForFindings, textKey } from "@/lib/flags";

// THIS is the route that enforces "sellers can't sign up on their own."
// It is the only place a SELLER-role user is ever created, and it refuses
// to run unless a matching, unexpired, unredeemed Invite row exists.
// Never trust a client-side check for this - always verify the code here,
// server-side, against the database.
//
// Someone who already has a student account with the invited email accepts
// while logged in to it, and gets a mentor side on the same login
// (lib/sides.ts). No password is asked for then.
export async function POST(req: Request) {
  const body = await readBody(req);
  const { code, email: rawEmail, password, name, credential, bio, timeZone } = body;

  if (isBot(body)) return NextResponse.json({ error: "Something went wrong" }, { status: 400 });
  const r = await rateLimit(RATE_LIMITS.signupPerIpHour, ipKey(req));
  if (!r.ok) return tooMany(r.retryAfterSec);
  if (!(await verifyRecaptcha(body.recaptchaToken, "mentor_signup", clientIp(req)))) {
    return NextResponse.json({ error: RECAPTCHA_FAILED }, { status: 400 });
  }

  const email = normalizeEmail(rawEmail);
  if (typeof code !== "string" || !email || !isNonEmptyString(name, LIMITS.name)) {
    return NextResponse.json({ error: "Invite code, name, email, and password are required" }, { status: 400 });
  }
  // Fully logged in (not halfway through 2-step) as the student with this email?
  const me = sessionUser(await getSession());
  const student = me?.role === "BUYER"
    ? await prisma.user.findFirst({ where: { id: me.id, email: { equals: email, mode: "insensitive" }, role: "BUYER", deletedAt: null }, select: { id: true, dateOfBirth: true } })
    : null;
  if (!student && !isValidNewPassword(password)) return NextResponse.json({ error: PASSWORD_RULE }, { status: 400 });
  if (isReservedName(name)) return NextResponse.json({ error: RESERVED_NAME_ERROR }, { status: 400 });
  if (!acceptedAgreement(body.agreement)) {
    return NextResponse.json({ error: "Please read and accept the Mentor Agreement and the Terms of Service" }, { status: 400 });
  }
  if ((credential && (typeof credential !== "string" || credential.length > LIMITS.credential)) ||
      (bio && (typeof bio !== "string" || bio.length > LIMITS.bio))) {
    return NextResponse.json({ error: "Credential or bio is too long" }, { status: 400 });
  }

  const invite = await prisma.invite.findUnique({ where: { code: code.trim().toUpperCase() } });

  if (!invite) {
    return NextResponse.json({ error: "That invite code doesn't exist or was cancelled" }, { status: 400 });
  }
  if (invite.status !== "PENDING") {
    return NextResponse.json({ error: "That invite code has already been used or is no longer valid" }, { status: 400 });
  }
  if (invite.expiresAt < new Date()) {
    await prisma.invite.update({ where: { id: invite.id }, data: { status: "EXPIRED" } });
    return NextResponse.json({ error: "That invite code has expired - ask the admin for a new one" }, { status: 400 });
  }
  if (invite.email.toLowerCase() !== email) {
    return NextResponse.json({ error: "This code was issued to a different email address" }, { status: 400 });
  }

  const check = await checkInviteEmail(email);
  if (check.problem) return NextResponse.json({ error: "This invite can't be used with that account. Please contact us and we'll sort it out." }, { status: 409 });
  if (check.student && !student) {
    return NextResponse.json({ error: "You already have a student account with this email. Log in to it first, then open this invite again.", code: "LOGIN_FIRST" }, { status: 409 });
  }
  // Mentors are adults, so we need their age before adding a mentor side.
  if (student && !student.dateOfBirth) return NextResponse.json({ error: "Please add your date of birth first (reload the page to see the form)." }, { status: 400 });

  // Medical school (#85): what they picked on the join page, or else the
  // school from their mentor application.
  const fromApplication = await applicationSchoolsForInvite(invite.id, email).catch(() => null);
  const medicalSchool = normalizeMedicalSchool(body.medicalSchool) || fromApplication?.medicalSchool || null;
  // Applied as an undergrad (BS/MD), gap year or other: their stage and
  // school carry over. Undergrads get the same setup as picking "Undergrad
  // student" on the profile, including "BS/MD" under "Who you're best for".
  const undergradFromApplication = fromApplication?.undergradSchool || null;
  const typedUndergradSchool = typeof body.undergradSchool === "string" ? body.undergradSchool.replace(/\s+/g, " ").trim().slice(0, UNDERGRAD_SCHOOL_MAX) : "";
  const undergradData = undergradFromApplication
    ? { mentorStage: fromApplication?.stage, undergradSchool: typedUndergradSchool || undergradFromApplication, ...(fromApplication?.stage === "UNDERGRAD" ? { bestFor: ["BS_MD"] } : {}) }
    : {};

  const firstVisit = signupAttribution(req.headers.get("cookie"));
  const passwordHash = student ? null : await bcrypt.hash(password, 12);
  const agreementLabel = await mentorAgreementLabel();

  // Transaction: burn the invite code and create the seller together. The
  // invite update is conditional on it still being PENDING, so a code can
  // never be redeemed twice even under concurrent requests.
  try {
    const user = await prisma.$transaction(async (tx) => {
      const burned = await tx.invite.updateMany({
        where: { id: invite.id, status: "PENDING" },
        data: { status: "REDEEMED" },
      });
      if (burned.count === 0) throw new Error("INVITE_ALREADY_USED");
      const profile = {
          name: name.trim(), credential: credential || null, bio: bio || null, timeZone: isValidTimeZone(timeZone) ? timeZone : null,
          // An invite email counts as a confirmed address.
          emailVerified: new Date(),
          mentorAgreementVersion: agreementLabel,
          mentorAgreementAt: new Date(),
          medicalSchool,
          ...undergradData,
          // Mentors always join through an invite; the detail keeps how
          // they first found the site, if we know.
          signupSource: "invite",
          signupDetail: firstVisit.signupSource ? [firstVisit.signupSource, firstVisit.signupDetail].filter(Boolean).join(" ").slice(0, 200) : null,
      };
      const created = student ? await addSide(tx, student.id, "SELLER", profile) : await tx.user.create({ data: { ...profile, email, passwordHash, role: "SELLER" } });
      await tx.invite.update({ where: { id: invite.id }, data: { redeemedByUserId: created.id } });
      return created;
    });
    await recordSignup(user.id, req.headers.get("cookie"), user.signupSource);
    // Mentor Agreement + Terms, Privacy and Community Guidelines (#105).
    await recordAcceptances(user, requiredKindsFor("SELLER"), "MENTOR_JOIN", requestMeta(req)).catch((err) => console.error("Couldn't record the mentor's agreement:", err));
    if (body.rules === true) await recordOnsiteRules(user, "MENTOR_JOIN", requestMeta(req)).catch((err) => console.error("Couldn't record the on-site rules:", err));
    const text = [credential, bio].filter((t) => typeof t === "string" && t).join("\n");
    if (text) await createFlagsForFindings(checkText(text).findings, { evidence: text.slice(0, 2000), subjectUserId: user.id, dedupeKey: `profile:${user.id}:${textKey(text)}` });
    return NextResponse.json({ id: user.id, email: user.email, name: user.name, added: !!student });
  } catch (err: any) {
    if (err?.message === "INVITE_ALREADY_USED" || err?.message === "ALREADY_LINKED" || err?.code === "P2002") {
      return NextResponse.json({ error: "That invite has already been used, or this email already has an account" }, { status: 409 });
    }
    throw err;
  }
}
