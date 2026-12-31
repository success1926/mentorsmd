import { SHOWN_REVIEW } from "@/lib/reviewShown";
import { prisma } from "@/lib/prisma";
import { isDemo, listedForDemo } from "@/lib/demo";
import { isMentorListed, isMentorVisible } from "@/lib/mentor";
import { offersFor } from "@/lib/offers";
import { publicCache, toDate } from "@/lib/publicCache";
import { offerPrice, offerMinutes, offerRate } from "@/lib/pricing";
import { languagesOf, rolesOf } from "@/lib/profileCompleteness";
import type { PreviewState, PublicOffer } from "@/app/mentors/[id]/ProfileClient";

// A mentor's public profile, for the website's profile page
// (app/mentors/[id]/page.tsx) and the phone app (/api/mentors/[id]), so
// both show exactly the same thing.

// Everything returned here is sent to the browser (ProfileClient is a
// client component). Public fields only - never email, passwordHash,
// stripeAccountId, calendar addresses or lockout counters.
async function loadProfile(id: string, onlyBookable: boolean, withRemoved = false) {
  const seller = await prisma.user.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      role: true,
      credential: true,
      bio: true,
      photoUrl: true,
      mentorStage: true,
      schoolType: true,
      medicalSchool: true,
      undergradSchool: true,
      profileStatus: true,
      pausedUntil: true,
      awayNote: true,
      acceptsMinors: true,
      safetyHoldAt: true,
      profileCompleteAt: true,
      // Profile sections (redesign Oct 2026)
      hasAdmissionsRoles: true,
      admissionsRoles: true,
      yearsAdvising: true,
      applicantsSupported: true,
      strongestStages: true,
      specialtyInterest: true,
      researchSummary: true,
      bestFor: true,
      bestForOther: true,
      highlights: true,
      knownFor: true,
      languages: true,
      funFact: true,
      clientSchools: true,
      hourlyRateCents: true,
    },
  });
  if (!seller) return null;
  const [offers, reviews, reviewStats] = await Promise.all([
    offersFor(id, { onlyBookable }),
    prisma.review.findMany({
      where: { sellerId: id, ...(withRemoved ? {} : SHOWN_REVIEW) },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: {
        id: true, rating: true, comment: true, createdAt: true, buyerId: true, removedAt: true,
        buyer: { select: { name: true } },
        order: { select: { packageTitle: true, gig: { select: { title: true } } } },
      },
    }),
    // Count and average over every review, not just the 50 listed.
    prisma.review.aggregate({ where: { sellerId: id, ...SHOWN_REVIEW }, _count: { _all: true }, _avg: { rating: true } }),
  ]);
  return { seller, offers, reviews, reviewCount: reviewStats._count._all, avgRating: reviewStats._avg.rating };
}

// What students and visitors see, shared for up to a minute (lib/publicCache.ts).
export const cachedPublicProfile = publicCache("mentor-profile-v4", (id: string) => loadProfile(id, true));

type Viewer = { id?: string | null; role?: string | null };

// Everything the profile shows, for this viewer, or null when they can't
// see it (not a mentor, or a removed profile for anyone but the mentor and
// admins). withRemovedReviews: also list the reviews an admin took off the
// site (for admins who can put them back); they never count in the rating.
export async function mentorProfileView(id: string, viewer: Viewer, withRemovedReviews = false) {
  const viewerRole = viewer.role;
  const viewerId = viewer.id;
  // Demo mentors exist only for demo logins and Admin (lib/demo.ts).
  if (isDemo(id) && !isDemo(viewerId) && viewerRole !== "ADMIN") return null;
  // Preview (mentor area v2): the mentor looking at their own profile sees
  // it exactly as students do, even while it's hidden, plus offers students
  // can't see yet (the Hourly offer switched off, or no rate set), marked
  // "Not visible to students". They (and admins) always get it fresh.
  const preview = viewerId === id;
  const data = preview || viewerRole === "ADMIN" ? await loadProfile(id, !preview, withRemovedReviews) : await cachedPublicProfile(id);

  if (!data || data.seller.role !== "SELLER") return null;
  const { offers } = data;
  // The cache stores JSON, so its dates come back as text.
  const seller = {
    ...data.seller,
    pausedUntil: data.seller.pausedUntil && toDate(data.seller.pausedUntil),
    safetyHoldAt: data.seller.safetyHoldAt && toDate(data.seller.safetyHoldAt),
    profileCompleteAt: data.seller.profileCompleteAt && toDate(data.seller.profileCompleteAt),
  };
  const reviews = data.reviews.map((r) => ({ ...r, createdAt: toDate(r.createdAt) }));
  // Removed profiles are gone for everyone except admins and the mentor themselves.
  if (seller.profileStatus === "REMOVED" && viewerRole !== "ADMIN" && !preview) return null;

  // A student under 18 looking at a mentor who works with 18+ only.
  const viewerIsMinor =
    viewerRole === "BUYER" && viewerId && !seller.acceptsMinors
      ? !!(await prisma.user.findUnique({ where: { id: viewerId }, select: { minorStatus: true } }))?.minorStatus
      : false;

  const rate = seller.hourlyRateCents;
  const toOffer = (g: (typeof offers.packages)[number]): PublicOffer => ({
    id: g.id,
    kind: g.kind as PublicOffer["kind"],
    title: g.title,
    description: g.description,
    minutes: offerMinutes(g),
    rateCents: offerRate(g, rate) ?? 0,
    price: offerPrice(g, rate) ?? g.price,
    format: g.format,
    service: g.service,
    serviceOther: g.serviceOther,
    coverUrl: g.coverUrl,
    hiddenFromStudents: !(g.active && g.price > 0) || undefined,
  });

  const { role, profileStatus, pausedUntil, acceptsMinors, safetyHoldAt, profileCompleteAt, hasAdmissionsRoles, admissionsRoles, languages, ...publicSeller } = seller;
  const demo = !preview && listedForDemo(viewerId, seller);
  const available = demo || isMentorVisible({ profileStatus, pausedUntil });
  const listed = demo || isMentorListed({ profileStatus, pausedUntil, safetyHoldAt, profileCompleteAt });
  // Why the profile is hidden, for the preview banner (the mentor only).
  const previewState: PreviewState = !preview
    ? null
    : listed
      ? "LIVE"
      : !profileCompleteAt
        ? "INCOMPLETE"
        : profileStatus === "REMOVED"
          ? "REMOVED"
          : safetyHoldAt
            ? "HOLD"
            : "PAUSED";

  return {
    seller: {
      ...publicSeller,
      // Answered "No" to the admissions question: no roles on the profile.
      admissionsRoles: hasAdmissionsRoles === false ? [] : rolesOf(admissionsRoles),
      languages: languagesOf(languages),
      available,
      listed,
      status: profileStatus,
      pausedUntil: pausedUntil ? pausedUntil.toISOString() : null,
      adultsOnlyForViewer: viewerIsMinor,
      // Over all of the mentor's reviews (the list below holds the newest 50).
      reviewCount: data.reviewCount,
      avgRating: data.avgRating,
    },
    previewState,
    offers: {
      hourly: offers.hourly ? toOffer(offers.hourly) : null,
      bundles: offers.bundles.map(toOffer),
      packages: offers.packages.map(toOffer),
    },
    reviews: reviews.map((r) => ({
      id: r.id,
      rating: r.rating,
      comment: r.comment,
      createdAt: r.createdAt.toISOString(),
      // The viewer wrote it, so they get no Report button.
      mine: !!viewerId && r.buyerId === viewerId,
      removed: !!r.removedAt,
      // first name + last initial only
      author: r.buyer.name.split(" ")[0] + (r.buyer.name.split(" ")[1] ? ` ${r.buyer.name.split(" ")[1][0]}.` : ""),
      // which package was bought
      bought: r.order.packageTitle || r.order.gig.title,
    })),
  };
}
