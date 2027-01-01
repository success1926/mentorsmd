import { NextResponse } from "next/server";
import { readBody } from "@/lib/body";
import { prisma } from "@/lib/prisma";
import { LIMITS, isNonEmptyString } from "@/lib/validate";
import { SCHOOL_TYPES, STAGES, UNDERGRAD_SCHOOL_MAX, isUndergrad, isValue, ownSchoolLabel, schoolTypeOptional, usesOwnSchool } from "@/lib/options";
import { parseMentorProfile } from "@/lib/mentorProfileInput";
import { profileFieldsSelect, profileProgress } from "@/lib/profileCompleteness";
import { syncProfileComplete } from "@/lib/profileSync";
import { checkText } from "@/lib/moderation";
import { createFlagsForFindings, textKey } from "@/lib/flags";
import { hasAvailability } from "@/lib/schedule";
import { isValidTimeZone } from "@/lib/tz";
import { RESERVED_NAME_ERROR, isReservedName } from "@/lib/reservedNames";
import { normalizeMedicalSchool } from "@/lib/medicalSchools";
import { requireUser } from "@/lib/session";

function safeHost(url: string) {
  try {
    return new URL(url).hostname;
  } catch {
    return "your calendar";
  }
}

// The logged-in user's own profile. Anyone can edit their name; coaches
// can also edit the credential and bio shown on their public profile.
// The photo is set separately by /api/profile/photo (it's a file upload).

export async function GET() {
  const signedIn = await requireUser();
  if (signedIn instanceof NextResponse) return signedIn;

  const user = await prisma.user.findUnique({
    where: { id: signedIn.id },
    select: {
      id: true, name: true, email: true, role: true, credential: true, bio: true, photoUrl: true, passwordHash: true,
      mentorStage: true, schoolType: true, medicalSchool: true, undergradSchool: true,
      ...profileFieldsSelect, bestForOther: true, clientSchools: true, profileCompleteAt: true,
      profileStatus: true, pausedUntil: true, awayNote: true, removedAt: true, removedByAdmin: true,
      timeZone: true, weeklyHours: true, bufferMinutes: true, minNoticeHours: true, bookingWindowDays: true, daysOff: true,
      externalCalUrl: true, externalCalError: true, externalBusyFetchedAt: true, googleCalEmail: true, googleCalConnectedAt: true,
      acceptsMinors: true, dateOfBirth: true, minorStatus: true, linkedUserId: true,
    },
  });
  if (!user) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const { passwordHash, externalCalUrl, googleCalEmail, googleCalConnectedAt, ...profile } = user;
  // Under-18 students: when their parent gave consent (Settings).
  const consent =
    user.role === "BUYER" && user.minorStatus
      ? await prisma.parentConsent.findFirst({ where: { userId: user.id, status: "CONSENTED" }, orderBy: { consentedAt: "desc" }, select: { consentedAt: true } })
      : null;
  // Never send the hash itself - just whether one exists (Google-only
  // accounts have none, so they can't "change" a password). The secret
  // calendar address is only shown shortened.
  return NextResponse.json({
    profile: {
      ...profile,
      hasPassword: !!passwordHash,
      hasAvailability: hasAvailability(user.weeklyHours),
      // "Finish your profile" checklist (mentors only).
      ...(user.role === "SELLER" ? { progress: profileProgress(user) } : {}),
      externalCal: externalCalUrl ? { host: safeHost(externalCalUrl) } : null,
      googleCal: googleCalConnectedAt ? { email: googleCalEmail, connectedAt: googleCalConnectedAt } : null,
      parentConsentAt: consent?.consentedAt ?? null,
    },
  });
}

export async function PATCH(req: Request) {
  const signedIn = await requireUser();
  if (signedIn instanceof NextResponse) return signedIn;

  const userId = signedIn.id;
  const isSeller = signedIn.role === "SELLER";
  const body = await readBody(req);
  const data: {
    name?: string;
    credential?: string | null;
    bio?: string | null;
    mentorStage?: string;
    schoolType?: string | null;
    timeZone?: string;
    acceptsMinors?: boolean;
    medicalSchool?: string | null;
    undergradSchool?: string | null;
    [section: string]: unknown; // the profile sections (lib/mentorProfileInput.ts)
  } = {};

  // Time zone: anyone. `onlyIfEmpty` is the automatic browser detection,
  // which never overwrites a zone the person picked themselves.
  if (body.timeZone !== undefined) {
    if (!isValidTimeZone(body.timeZone)) return NextResponse.json({ error: "Pick a valid time zone" }, { status: 400 });
    if (body.onlyIfEmpty) {
      await prisma.user.updateMany({ where: { id: userId, timeZone: null }, data: { timeZone: body.timeZone } });
      if (Object.keys(body).every((k) => k === "timeZone" || k === "onlyIfEmpty")) return NextResponse.json({ ok: true });
    } else {
      data.timeZone = body.timeZone;
    }
  }

  if (body.name !== undefined) {
    if (!isNonEmptyString(body.name, LIMITS.name)) {
      return NextResponse.json({ error: `Name is required (max ${LIMITS.name} characters)` }, { status: 400 });
    }
    // Admins may use any name; nobody else can pose as staff.
    if (signedIn.role !== "ADMIN" && isReservedName(body.name)) {
      return NextResponse.json({ error: RESERVED_NAME_ERROR }, { status: 400 });
    }
    data.name = body.name.trim();
  }

  if (isSeller) {
    if (body.credential !== undefined) {
      if (!isNonEmptyString(body.credential, LIMITS.credential)) {
        return NextResponse.json({ error: `Credential is required (max ${LIMITS.credential} characters)` }, { status: 400 });
      }
      data.credential = body.credential.trim();
    }
    if (body.bio !== undefined) {
      if (typeof body.bio !== "string" || body.bio.length > LIMITS.bio) {
        return NextResponse.json({ error: `Bio must be under ${LIMITS.bio} characters` }, { status: 400 });
      }
      data.bio = body.bio.trim() || null;
    }
    // Mentor-level search answers (asked once, used for every package).
    if (body.mentorStage !== undefined) {
      if (!isValue(STAGES, body.mentorStage)) return NextResponse.json({ error: "Pick your stage" }, { status: 400 });
      data.mentorStage = body.mentorStage;
    }
    if (body.schoolType !== undefined) {
      // Null clears it (only where it's optional, checked below).
      if (body.schoolType !== null && !isValue(SCHOOL_TYPES, body.schoolType)) return NextResponse.json({ error: "Pick your school type" }, { status: 400 });
      data.schoolType = body.schoolType;
    }
    // Undergrads, gap years and others give their own school instead; for
    // them the medical school is optional (and can be cleared).
    const current = await prisma.user.findUnique({ where: { id: userId }, select: { mentorStage: true, bestFor: true } });
    const stage = data.mentorStage ?? current?.mentorStage;
    if (body.schoolType === null && !schoolTypeOptional(stage)) return NextResponse.json({ error: "Pick your school type" }, { status: 400 });
    const undergrad = usesOwnSchool(stage);
    // Medical school (#85): picked from the list or typed in.
    if (body.medicalSchool !== undefined) {
      const school = normalizeMedicalSchool(body.medicalSchool);
      if (!school && !undergrad) return NextResponse.json({ error: "Enter your medical school" }, { status: 400 });
      data.medicalSchool = school;
    }
    if (body.undergradSchool !== undefined) {
      const school = typeof body.undergradSchool === "string" ? body.undergradSchool.replace(/\s+/g, " ").trim().slice(0, UNDERGRAD_SCHOOL_MAX) : "";
      if (!school && undergrad) return NextResponse.json({ error: `Enter your ${ownSchoolLabel(stage).toLowerCase()}` }, { status: 400 });
      data.undergradSchool = school || null;
    }
    // Becoming an undergrad mentor ticks "BS/MD" under "Who you're best
    // for" (they can untick it).
    if (isUndergrad(data.mentorStage) && !isUndergrad(current?.mentorStage) && body.bestFor === undefined && current && !current.bestFor.includes("BS_MD")) {
      data.bestFor = [...current.bestFor, "BS_MD"];
    }
    // "Work with students under 18" (#110).
    if (body.acceptsMinors !== undefined) {
      if (typeof body.acceptsMinors !== "boolean") return NextResponse.json({ error: "Invalid setting" }, { status: 400 });
      data.acceptsMinors = body.acceptsMinors;
    }
    // The profile sections behind "Finish your profile" (redesign Oct 2026).
    const sections = parseMentorProfile(body);
    if ("error" in sections) return NextResponse.json({ error: sections.error }, { status: 400 });
    Object.assign(data, sections.data);
  }

  const updated = await prisma.user.update({
    where: { id: userId },
    data: data as any,
    select: { id: true, name: true, credential: true, bio: true, photoUrl: true, mentorStage: true, schoolType: true, medicalSchool: true, undergradSchool: true, timeZone: true, acceptsMinors: true },
  });

  if (isSeller) {
    // Listed (or hidden) as soon as the checklist is (or isn't) complete.
    await syncProfileComplete(userId);
    // Contact details or "pay me outside" anywhere on the profile: flagged
    // for review, as for packages.
    const text = [data.credential, data.bestForOther, ...((data.admissionsRoles as { place?: string }[]) || []).map((r) => r.place), data.bio, data.researchSummary, data.funFact, data.specialtyInterest, ...((data.highlights as string[]) || []), ...((data.knownFor as string[]) || [])]
      .filter((t) => typeof t === "string" && t)
      .join("\n");
    if (text) {
      await createFlagsForFindings(checkText(text).findings, {
        evidence: text.slice(0, 2000),
        subjectUserId: userId,
        dedupeKey: `profile:${userId}:${textKey(text)}`,
      });
    }
  }
  return NextResponse.json({ profile: updated });
}
