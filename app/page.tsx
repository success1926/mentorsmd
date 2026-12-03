import Link from "next/link";
import { RoleCta } from "@/components/RoleCta";
import { ReviewWall } from "@/components/ReviewWall";
import { VettingSection } from "@/components/VettingSection";
import { FaqSection } from "@/components/FaqSection";
import { Underline } from "@/components/Underline";
import { ReviewStats } from "@/components/ReviewStats";
import { Icon, ICONS, SectionHead } from "@/components/ui";
import { HowItWorks } from "@/components/HowItWorks";
import { PathCard } from "@/components/PathCard";
import { PaintSlides } from "@/components/PaintSlides";
import { MentorSlides } from "@/components/MentorSlides";
import { TeamStrip } from "@/components/TeamStrip";
import { seniorPeople } from "@/components/SeniorPeople";
import { SafetyBand } from "@/components/SafetyBand";
import { CloseBand } from "@/components/FooterClose";
import { getSchoolLogos } from "@/lib/schoolLogos";
import { getFeaturedMentors, getReviewStats } from "@/lib/mentorQueries";
import { HOME_WALL_REVIEWS, REVIEW_WALL_MIN, getReviewWall } from "@/lib/reviewWall";
import { safeHref } from "@/lib/siteContent";
import { getSiteContent } from "@/lib/siteContentStore";
import { PageSections } from "@/components/website/PageSections";
import { SchoolMarquee } from "@/components/SchoolMarquee";
import { SchoolWall } from "@/components/SchoolWall";
import { FirstVisitIntro } from "@/components/FirstVisitIntro";
import { MOMENTS } from "@/lib/moments";

// The homepage keeps the site-wide title and description (app/layout.tsx).
export const metadata = { alternates: { canonical: "/" } };

export const dynamic = "force-dynamic"; // mentor cards and review counts read live data

export default async function HomePage() {
  const [mentors, stats, c, settings, logos, team, hiw] = await Promise.all([getFeaturedMentors(200), getReviewStats(), getSiteContent("home"), getSiteContent("siteSettings"), getSchoolLogos(), getSiteContent("seniorTeam"), getSiteContent("howItWorks")]);
  const wall = await getReviewWall(c.testimonials, HOME_WALL_REVIEWS);
  // One school strip near the top: the scrolling logo strip when it's on
  // (Site settings has schools and the Layout doesn't hide it), otherwise
  // the hero's plain list of names.
  const logoStripShown = settings.mentorSchools.length > 0 && c.layout.some((l) => l.id === "schoolLogos" && !l.hidden);

  // Each section by its id in lib/pageLayout.ts; shown in the order (and
  // with the hidden ones and added sections) from Admin -> Website -> Layout.
  const sections: Record<string, React.ReactNode> = {
    hero: (
      <section className="home-hero">
        <div className="wrap">
          <div className="page-top">
            <div>
              {c.heroEyebrow && <span className="eyebrow">{c.heroEyebrow}</span>}
              <h1 className="hero-title">
                <Underline text={c.heroTitle} phrase={c.heroUnderline} />
              </h1>
            </div>
            <div className="hero-r">
              {c.heroSub && <p className="hero-sub">{c.heroSub}</p>}
              <form action="/mentors" method="get" className="hero-search" role="search">
                <input name="q" aria-label="Search for help" placeholder={c.searchPlaceholder} />
                <button type="submit" className="btn btn-primary" aria-label="Search mentors">
                  <span className="hide-mobile">Search Mentors</span>
                  <Icon d={ICONS.arrow} size={18} />
                </button>
              </form>
              {c.quickTopics.length > 0 && (
                <div className="hero-topics">
                  <span>Popular:</span>
                  {c.quickTopics.map((q, i) => (
                    <Link key={i} href={safeHref(q.href)}>
                      {q.label}
                    </Link>
                  ))}
                </div>
              )}
              {stats.count >= 3 && stats.avg !== null && (
                <div className="hero-proof">
                  <ReviewStats count={stats.count} avg={stats.avg} />
                </div>
              )}
            </div>
          </div>
          <PaintSlides photos={[{ src: c.heroImage, alt: c.heroImageAlt }, ...c.heroPhotos.map((p) => ({ src: p.photo, alt: p.alt }))].filter((p) => p.src)} />
          {c.schools.length > 0 && !logoStripShown && (
            <div className="school-strip">
              <span className="eyebrow">{c.schoolsLabel}</span>
              <div className="school-strip-names">
                {c.schools.map((s, i) => (
                  <b key={i}>{s}</b>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>
    ),

    // Schools picked in Admin -> Website -> Site settings; hidden while empty.
    schoolLogos: settings.mentorSchools.length > 0 && <SchoolMarquee label={settings.mentorSchoolsTitle} schools={settings.mentorSchools} />,

    paths: (
      <section className="home-section">
        <div className="wrap">
          <SectionHead center eyebrow={c.pathsEyebrow} title={<Underline text={c.pathsTitle} phrase={c.pathsUnderline} />} lede={c.pathsText} />
          <div className="paths section-body">
            {/* Two side by side, then a wide one, and so on; a lone last card is wide. */}
            {c.paths.map((p, i) => <PathCard key={i} p={p} i={i} wide={i % 3 === 2 || (i % 3 === 0 && i === c.paths.length - 1)} />)}
          </div>
        </div>
      </section>
    ),

    // Also on /how-it-works; hidden here by default (lib/pageLayout.ts).
    vetting: <VettingSection c={c} id="vetting" />,

    // Every listed mentor, in a slideshow that never ends (Dec 2 2026).
    featured: mentors.length > 0 && (
      <section className="home-section featured-section">
        <div className="wrap section-head-row">
          <SectionHead eyebrow={c.featuredEyebrow} title={c.featuredTitle} />
          {c.featuredLink && <Link href="/mentors" className="link">{c.featuredLink}</Link>}
        </div>
        <MentorSlides
          logos={logos}
          mentors={mentors.map((m) => ({ id: m.id, name: m.name, photoUrl: m.photoUrl, summary: m.summary, credential: m.credential, mentorStage: m.mentorStage, cardSchool: m.cardSchool, clientSchools: m.clientSchools, avgRating: m.avgRating, reviewCount: m.reviewCount, hourlyRateCents: m.hourlyRateCents, fromRateCents: m.fromRateCents }))}
        />
      </section>
    ),

    // How it works: rows that open one after another beside the phone
    // slideshow (components/HowItWorks.tsx). Kept short: vetting and the
    // questions live on /how-it-works, linked under the rows.
    features: c.features.length > 0 && (
      <section className="home-section anchor-target" id="how-it-works">
        <div className="wrap">
          <SectionHead eyebrow={c.featuresEyebrow} title={<Underline text={c.featuresTitle} phrase={c.featuresUnderline} />} />
          <div className="section-body">
            <HowItWorks
              items={c.features}
              footer={
                c.featuresButton || c.featuresMoreLink ? (
                  <div className="row-wrap how-footer-row">
                    {c.featuresButton && <RoleCta href="/signup" label={c.featuresButton} className="btn btn-primary" />}
                    {c.featuresMoreLink && <Link href="/how-it-works" className="link">{c.featuresMoreLink}</Link>}
                  </div>
                ) : null
              }
            />
          </div>
        </div>
      </section>
    ),

    // Where students got in (Admin -> Website -> Site settings); hidden while empty.
    acceptedList: settings.acceptedSchools.length > 0 && <SchoolWall label={settings.acceptedTitle} schools={settings.acceptedSchools} max={12} />,

    testimonials: wall.length >= REVIEW_WALL_MIN && (
        <section id="reviews" className="home-section anchor-target">
          <div className="wrap">
            <SectionHead center eyebrow={c.testimonialsEyebrow} title={c.testimonialsTitle} />
            <div className="section-body">
              <ReviewWall items={wall} rail />
            </div>
          </div>
        </section>
    ),

    // The senior team cards; people and photos come from the Senior team page.
    team: team.people.length > 0 && (
      <section className="dark-band team-band" data-dark>
        <div className="wrap">
          {c.vetEyebrow && <span className="eyebrow">{c.vetEyebrow}</span>}
          <h2 className="section-title">{c.vetTitle}</h2>
        </div>
        <TeamStrip people={seniorPeople(team.people)} />
      </section>
    ),

    // The four safety promises, edited with How it works.
    safety: hiw.protectItems.length > 0 && <SafetyBand c={{ ...hiw, protectEyebrow: "" }} />,

    // Only once questions are added in Admin -> Website. Shown in full on
    // /how-it-works; hidden here by default (lib/pageLayout.ts).
    faq: <FaqSection title={c.faqTitle} faq={c.faq} />,

    cta: (
      <section className="dark-band close-section" data-dark>
        <div className="wrap">
          <CloseBand eyebrow={c.ctaEyebrow} title={c.ctaTitle} text={c.ctaText}>
            <RoleCta href="/mentors" label={c.ctaButton} className="btn btn-primary" />
          </CloseBand>
        </div>
      </section>
    ),
  };

  return (
    <div>
      {MOMENTS.firstVisitIntro && <FirstVisitIntro mentors={mentors.slice(0, 24).map((m) => ({ id: m.id, name: m.name, photoUrl: m.photoUrl }))} />}
      <PageSections page="home" layout={c.layout} sections={sections} navGap="hero" />
    </div>
  );
}
