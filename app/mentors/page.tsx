import { Suspense } from "react";
import Link from "next/link";
import { EmptyState, LoadingBlock } from "@/components/ui";
import { getSchoolLogos } from "@/lib/schoolLogos";
import { headers } from "next/headers";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { parseBrowseFilters, searchMentors, type BrowseFilters as Filters } from "@/lib/mentorQueries";
import { attributionFromCookieHeader } from "@/lib/activity";
import { logBrowseSearch } from "@/lib/searchLog";
import { getSiteContent } from "@/lib/siteContentStore";
import { PageTop } from "@/components/PageTop";
import { WaitlistBox } from "@/components/WaitlistBox";
import { GuidedBrowse, type BrowseMentor } from "@/components/GuidedBrowse";
import { matchMentor } from "@/lib/guidedMatch";
import { MENTOR_QUICK_LINKS as QUICK, quickLinkHref } from "@/lib/options";

export const dynamic = "force-dynamic";
export const metadata = { alternates: { canonical: "/mentors" }, title: "Find Your Mentor", description: "Browse vetted medical school admissions mentors by specialty, who they help most and price: personal statements, secondaries, MMI and interview prep, MCAT and more." };

type SP = Record<string, string | string[] | undefined>;

// Student demand (#82): every search or filter is logged (lib/searchLog.ts).
async function logSearch(f: Filters, resultCount: number) {
  try {
    const h = await headers();
    const session = await getServerSession(authOptions);
    const { visitorId } = attributionFromCookieHeader(h.get("cookie"));
    logBrowseSearch(f, resultCount, { userId: (session?.user as any)?.id, role: (session?.user as any)?.role, visitorId, userAgent: h.get("user-agent") });
  } catch (err) {
    console.error("Couldn't log the search:", err);
  }
}

function toParams(sp: SP) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) {
    if (Array.isArray(v)) v.forEach((x) => p.append(k, x));
    else if (v) p.set(k, v);
  }
  return p;
}

export default async function BrowsePage(props: { searchParams: Promise<SP> }) {
  const searchParams = await props.searchParams;
  const filters = parseBrowseFilters(searchParams);
  // Guided match (Nov 2026, components/GuidedBrowse.tsx): Best for,
  // Specialties and Price are ranked in the browser, so they aren't used to
  // narrow the list here. The search box and link-only filters (format,
  // stage, school type, rating) still narrow it on the server.
  const viewer = (await getServerSession(authOptions).catch(() => null))?.user as { id?: string } | undefined;
  const [mentors, c, logos] = await Promise.all([searchMentors({ ...filters, best: [], service: [], price: [] }, viewer?.id), getSiteContent("mentors"), getSchoolLogos()]);
  const picks = { best: filters.best, service: filters.service, price: filters.price };
  const fullMatches = mentors.filter((m) => matchMentor(m, picks).full).length;
  await logSearch(filters, fullMatches);
  const params = toParams(searchParams);
  const browse: BrowseMentor[] = mentors.map((m) => ({
    id: m.id,
    name: m.name,
    credential: m.credential,
    medicalSchool: m.medicalSchool,
    cardSchool: m.cardSchool,
    summary: m.summary,
    photoUrl: m.photoUrl,
    mentorStage: m.mentorStage,
    bestFor: m.bestFor,
    strongestStages: m.strongestStages,
    packageServices: m.packageServices,
    offerPrices: m.offerPrices,
    specialties: m.specialties,
    clientSchools: m.clientSchools,
    avgRating: m.avgRating,
    reviewCount: m.reviewCount,
    hourlyRateCents: m.hourlyRateCents,
    fromRateCents: m.fromRateCents,
    totalPackages: m.totalPackages,
    createdAt: m.createdAt.getTime(),
    knownFor: m.knownFor,
    roleTitles: m.roleTitles,
    languages: m.languages,
  }));
  const nothingListed = mentors.length === 0 && !filters.q && ![...params.keys()].some((k) => !["sort", "best", "service", "price"].includes(k));
  const activeQuick = QUICK.find((q) => (q.qs ? params.toString() === q.qs : params.toString() === "" || params.toString().startsWith("sort=")))?.label;

  return (
    <div className="wrap public-page">
      <PageTop eyebrow={c.eyebrow} title={c.title}>
        {c.intro && <p>{c.intro}</p>}
      </PageTop>
      <Suspense fallback={<LoadingBlock lines={2} cards={4} label="Loading mentors…" />}>
        <GuidedBrowse
          mentors={browse}
          logos={logos}
          q={filters.q}
          quick={
            // The one quick-filter row (the top bar doesn't repeat it on /mentors).
            <nav aria-label="Quick filters" className="browse-quick">
              {QUICK.map((q) => (
                <Link key={q.label} href={quickLinkHref(q)} scroll={false} aria-current={activeQuick === q.label ? "page" : undefined}>
                  {q.label}
                </Link>
              ))}
            </nav>
          }
          empty={
            nothingListed ? (
              <EmptyState
                title={c.emptyTitle}
                action={
                  <>
                    <div className="browse-empty-waitlist">
                      <WaitlistBox title={c.waitlistTitle} text={c.waitlistText} button={c.waitlistButton} success={c.waitlistSuccess} />
                    </div>
                    {c.emptyLink && <Link href="/become-a-mentor" className="link small">{c.emptyLink}</Link>}
                  </>
                }
              >
                {c.emptyText}
              </EmptyState>
            ) : undefined
          }
        />
      </Suspense>
    </div>
  );
}
