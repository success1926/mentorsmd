// "Finish your profile": the 10 sections a mentor must fill in before they
// show on Browse mentors / search / the homepage and can be bought from
// (docs/redesign-2026-10.md section 2). Pure functions, safe to import from
// both server and client code. The server keeps User.profileCompleteAt in
// step with this (lib/profileSync.ts), so browse can filter on it.
import type { Prisma } from "@prisma/client";
import { BEST_FOR, PROFILE_RULES as R, RATE_MIN_CENTS, STRONGEST_STAGES, countWords, isValue, ownSchoolLabel, schoolTypeOptional, usesOwnSchool } from "@/lib/options";

export type AdmissionsRole = { type: string; place: string; years: string; former: boolean };
export type Language = { name: string; level: string; canAdvise: boolean };

export type ProfileFields = {
  photoUrl: string | null;
  credential: string | null;
  medicalSchool: string | null;
  undergradSchool: string | null;
  mentorStage: string | null;
  schoolType: string | null;
  bio: string | null;
  hasAdmissionsRoles: boolean | null;
  admissionsRoles: unknown;
  yearsAdvising: number | null;
  applicantsSupported: number | null;
  strongestStages: string[];
  specialtyInterest: string | null;
  researchSummary: string | null;
  bestFor: string[];
  highlights: string[];
  knownFor: string[];
  languages: unknown;
  funFact: string | null;
  hourlyRateCents: number | null;
  // Live offers (kind + on/off), for the "Hourly & packages" step.
  gigs?: { kind: string | null; active: boolean }[];
};

const OFFER_KINDS: string[] = ["HOURLY", "BUNDLE", "SPECIALIZED"];

// The fields to load for the checklist (a Prisma select).
export const profileFieldsSelect = {
  photoUrl: true,
  credential: true,
  medicalSchool: true,
  undergradSchool: true,
  mentorStage: true,
  schoolType: true,
  bio: true,
  hasAdmissionsRoles: true,
  admissionsRoles: true,
  yearsAdvising: true,
  applicantsSupported: true,
  strongestStages: true,
  specialtyInterest: true,
  researchSummary: true,
  bestFor: true,
  highlights: true,
  knownFor: true,
  languages: true,
  funFact: true,
  hourlyRateCents: true,
  gigs: { where: { kind: { in: OFFER_KINDS } }, select: { kind: true, active: true } },
} as const;

// Mentors who finished every section (add to any "listed mentors" query).
export const completeProfileWhere: Prisma.UserWhereInput = { profileCompleteAt: { not: null } };

export function rolesOf(value: unknown): AdmissionsRole[] {
  return Array.isArray(value) ? (value as AdmissionsRole[]).filter((r) => r && typeof r === "object" && typeof r.type === "string") : [];
}

export function languagesOf(value: unknown): Language[] {
  return Array.isArray(value) ? (value as Language[]).filter((l) => l && typeof l === "object" && typeof l.name === "string" && l.name.trim()) : [];
}

// Where mentors edit these sections (each step has its own #anchor).
export const PROFILE_PAGE = "/dashboard/profile";

const filled = (s: string | null | undefined) => !!s && s.trim().length > 0;

export type ProfileSection = {
  key: string;
  label: string;
  done: boolean;
  hint: string; // what's still missing, in plain words
  href: string; // where to fix it
};

// Every mentor sells the same shape of offers (Nov 30 2026, modelled on
// Varun's profile): single hours switched on, plus at least
// OFFERS_MIN_PACKAGES packages, at least one hour pack and at least one
// bigger package. The mentor picks what's in them.
export const OFFERS_MIN_PACKAGES = 2;

export function offerCounts(gigs: ProfileFields["gigs"]) {
  const live = (gigs || []).filter((g) => g.active);
  return {
    hourlyOn: live.some((g) => g.kind === "HOURLY"),
    bundles: live.filter((g) => g.kind === "BUNDLE").length,
    packages: live.filter((g) => g.kind === "SPECIALIZED").length,
  };
}

// What's still missing from the offers rule, in plain words ("" when done).
export function offersMissing(gigs: ProfileFields["gigs"]) {
  const c = offerCounts(gigs);
  const missing = [
    !c.hourlyOn && "switch on single hours",
    c.bundles < 1 && "add an hour pack",
    c.packages < 1 && "add a bigger package",
    c.bundles >= 1 && c.packages >= 1 && c.bundles + c.packages < OFFERS_MIN_PACKAGES && `add ${OFFERS_MIN_PACKAGES - c.bundles - c.packages} more package`,
  ].filter(Boolean) as string[];
  return missing.length ? missing.join(", ").replace(/^./, (x) => x.toUpperCase()) : "";
}

export function profileSections(u: ProfileFields): ProfileSection[] {
  const roles = rolesOf(u.admissionsRoles);
  const langs = languagesOf(u.languages);
  const bioWords = countWords(u.bio || "");
  const researchWords = countWords(u.researchSummary || "");
  const highlights = (u.highlights || []).filter(filled);
  const knownFor = (u.knownFor || []).filter(filled);
  const stages = (u.strongestStages || []).filter((s) => isValue(STRONGEST_STAGES, s));
  const bestFor = (u.bestFor || []).filter((s) => isValue(BEST_FOR, s));

  const basicsMissing = [
    !u.photoUrl && "photo",
    !filled(u.credential) && "one-line credential",
    // Undergrads, gap years and others give their own school; the medical
    // school is optional for them.
    usesOwnSchool(u.mentorStage) ? !filled(u.undergradSchool) && ownSchoolLabel(u.mentorStage).toLowerCase() : !filled(u.medicalSchool) && "medical school",
    !u.mentorStage && "stage",
    !u.schoolType && !schoolTypeOptional(u.mentorStage) && "school type",
  ].filter(Boolean) as string[];
  // Step 3 (approved Oct 2026): the Yes / No question must be answered; Yes
  // needs at least one role, No needs none. Strongest stages are required
  // either way; years advising and applicants supported are optional.
  const admissionsMissing = [
    (u.hasAdmissionsRoles === null || u.hasAdmissionsRoles === undefined) && "Answer the Yes / No question",
    u.hasAdmissionsRoles === true && roles.length === 0 && "Add at least one role",
    stages.length === 0 && "Pick your strongest stages",
  ].filter(Boolean) as string[];
  const clinicalMissing = [
    !filled(u.specialtyInterest) && "specialty interest",
    researchWords < R.researchMinWords && `research (${researchWords} of ${R.researchMinWords} words)`,
  ].filter(Boolean) as string[];

  return [
    { key: "basics", label: "Photo & Basics", done: basicsMissing.length === 0, hint: basicsMissing.length ? `Add your ${basicsMissing.join(", ")}` : "", href: `${PROFILE_PAGE}#basics` },
    { key: "bio", label: "Bio", done: bioWords >= R.bioMinWords, hint: `${bioWords} of ${R.bioMinWords} words`, href: `${PROFILE_PAGE}#bio` },
    { key: "admissions", label: "Admissions Experience", done: admissionsMissing.length === 0, hint: admissionsMissing.join(" · "), href: `${PROFILE_PAGE}#admissions` },
    { key: "clinical", label: "Clinical & Research", done: clinicalMissing.length === 0, hint: clinicalMissing.length ? `Add ${clinicalMissing.join(", ")}` : "", href: `${PROFILE_PAGE}#clinical` },
    { key: "bestFor", label: "Who You're Best For", done: bestFor.length > 0, hint: "Pick at least one", href: `${PROFILE_PAGE}#best-for` },
    { key: "highlights", label: "Credentials & Highlights", done: highlights.length >= R.highlightsMin && highlights.length <= R.highlightsMax, hint: `${highlights.length} of ${R.highlightsMin} to ${R.highlightsMax} bullets`, href: `${PROFILE_PAGE}#highlights` },
    { key: "knownFor", label: "Known For", done: knownFor.length === R.knownForCount, hint: `${knownFor.length} of ${R.knownForCount} bullets`, href: `${PROFILE_PAGE}#known-for` },
    { key: "languages", label: "Languages", done: langs.length > 0, hint: "Add at least one language", href: `${PROFILE_PAGE}#languages` },
    { key: "funFact", label: "Fun Fact", done: filled(u.funFact), hint: "Add one or two sentences", href: `${PROFILE_PAGE}#fun-fact` },
    { key: "rate", label: "Hourly Rate", done: (u.hourlyRateCents ?? 0) >= RATE_MIN_CENTS, hint: "Set your hourly rate (at least $50)", href: "/dashboard/packages#rate" },
    ...(u.gigs !== undefined
      ? [{ key: "offers", label: "Hourly & Packages", done: !offersMissing(u.gigs), hint: offersMissing(u.gigs), href: "/dashboard/packages#packages" }]
      : []),
  ];
}

export function profileProgress(u: ProfileFields) {
  const sections = profileSections(u);
  const done = sections.filter((s) => s.done).length;
  return { sections, done, total: sections.length, complete: done === sections.length };
}

export function isProfileComplete(u: ProfileFields) {
  return profileProgress(u).complete;
}

// Admins can publish a mentor before every section is finished (Admin ->
// People). These few things still have to be there, or students would find a
// profile with nothing to read or buy. Empty = it can be published.
export function publishBlockers(u: ProfileFields): string[] {
  return [
    !filled(u.bio) && "a bio",
    (u.hourlyRateCents ?? 0) < RATE_MIN_CENTS && "an hourly rate",
    !(u.gigs || []).some((g) => g.active) && "single hours or a package switched on",
  ].filter(Boolean) as string[];
}
