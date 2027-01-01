import { notFound } from "next/navigation";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { isMentorListed } from "@/lib/mentor";
import { toDate } from "@/lib/publicCache";
import { cachedPublicProfile, mentorProfileView } from "@/lib/mentorProfile";
import { ProfileClient } from "./ProfileClient";
import { ProfileAbout, ProfileBody, ReviewList } from "./ProfileStatic";
import { isDemo } from "@/lib/demo";
import { adminCan } from "@/lib/adminTeam";
import { firstName } from "@/lib/format";
import { getSchoolLogos } from "@/lib/schoolLogos";
import type { Metadata } from "next";

export const dynamic = "force-dynamic";

// The data is put together in lib/mentorProfile.ts (shared with the phone
// app's /api/mentors/[id]).

// Each listed mentor's own title and description for search results and
// link previews ("Varun Challa, BS/MD Student | MentorsMD"). Hidden or
// removed profiles get a plain title so nothing about them leaks.
export async function generateMetadata(props: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const params = await props.params;
  if (isDemo(params.id)) return { title: "Mentor Profile", robots: { index: false } };
  const data = await cachedPublicProfile(params.id).catch(() => null);
  const s = data?.seller;
  if (!s || s.role !== "SELLER") return { title: "Mentor Profile" };
  const listed = isMentorListed({
    profileStatus: s.profileStatus,
    pausedUntil: s.pausedUntil && toDate(s.pausedUntil),
    safetyHoldAt: s.safetyHoldAt && toDate(s.safetyHoldAt),
    profileCompleteAt: s.profileCompleteAt && toDate(s.profileCompleteAt),
  });
  if (!listed) return { title: "Mentor Profile", robots: { index: false } };
  const title = s.credential ? `${s.name}, ${s.credential}` : s.name;
  const bio = (s.bio || "").replace(/\s+/g, " ").trim();
  const description = bio
    ? bio.length > 155 ? `${bio.slice(0, 152).trimEnd()}…` : bio
    : `${s.name} is a MentorsMD mentor, interviewed by our senior team. Message them for free or book a free 15-minute intro call.`;
  return {
    title,
    description,
    alternates: { canonical: `/mentors/${params.id}` },
    openGraph: { title: `${title} | MentorsMD`, description, ...(s.photoUrl?.startsWith("http") ? { images: [s.photoUrl] } : {}) },
  };
}

export default async function MentorProfilePage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const session = await getServerSession(authOptions);
  const role = (session?.user as any)?.role;
  // Admins who handle flags can remove a review here and put it back.
  const canRemove = role === "ADMIN" && (await adminCan("flags"));
  const [view, logos] = await Promise.all([mentorProfileView(params.id, { id: (session?.user as any)?.id, role }, canRemove), getSchoolLogos()]);
  if (!view) notFound();
  const reviews = view.reviews.filter((r) => !r.removed);
  // The sections that don't change are rendered here on the server
  // (ProfileStatic.tsx); ProfileClient adds the buttons and pop-ups.
  const first = firstName(view.seller.name) || view.seller.name;
  return (
    <ProfileClient
      seller={view.seller}
      previewState={view.previewState}
      offers={view.offers}
      reviews={reviews}
      logos={logos}
      about={<ProfileAbout seller={view.seller} offers={view.offers} reviews={reviews} />}
      body={<ProfileBody seller={view.seller} offers={view.offers} reviews={reviews} logos={logos} />}
      reviewList={<ReviewList reviews={view.reviews} first={first} action={canRemove ? "remove" : role === "BUYER" || role === "SELLER" ? "report" : null} />}
    />
  );
}
