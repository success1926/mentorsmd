import Link from "next/link";
import { RoleCta } from "@/components/RoleCta";
import { ReviewWall } from "@/components/ReviewWall";
import { VettingSection } from "@/components/VettingSection";
import { FaqSection } from "@/components/FaqSection";
import { Underline } from "@/components/Underline";
import { ScrollCue } from "@/components/ScrollCue";
import { Rail } from "@/components/Rail";
import { ReviewStats } from "@/components/ReviewStats";
import { Icon, ICONS, Rating, SectionHead, tintFor, initialsOf } from "@/components/ui";
import { HowItWorks } from "@/components/HowItWorks";
import { SchoolLogo, ClientSchools } from "@/components/SchoolLogo";
import { getSchoolLogos } from "@/lib/schoolLogos";
import { getFeaturedMentors, getReviewStats } from "@/lib/mentorQueries";
import { HOME_WALL_REVIEWS, REVIEW_WALL_MIN, getReviewWall } from "@/lib/reviewWall";
import { safeHref } from "@/lib/siteContent";
import { getSiteContent } from "@/lib/siteContentStore";
import { focusPosition, stripFocus } from "@/lib/imageFocus";
import { PageSections } from "@/components/website/PageSections";
import { SchoolMarquee } from "@/components/SchoolMarquee";
import { SchoolColumns } from "@/components/SchoolColumns";
import { FirstVisitIntro } from "@/components/FirstVisitIntro";
import { MOMENTS } from "@/lib/moments";
import { credentialLine, mentorRank, mentorStageTag, money } from "@/lib/options";

// The homepage keeps the site-wide title and description (app/layout.tsx).
export const metadata = { alternates: { canonical: "/" } };

export const dynamic = "force-dynamic"; // mentor cards and review counts read live data

// Card colors follow each item's position (shown when a path card has no
// photo; .soft-bg-N in app/styles/public.css, shared with the How it works
// panel); the text, links and photos are edited in Admin -> Website
// (defaults in lib/siteContent.ts).

export default async function HomePage() {
  const [mentors, stats, c, settings, logos] = await Promise.all([getFeaturedMentors(24), getReviewStats(), getSiteContent("home"), getSiteContent("siteSettings"), getSchoolLogos()]);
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
        <div className="blob hero-blob-1" />
        <div className="blob hero-blob-2" />
        <div className="blob hero-blob-3" />

        <div className="hero-body">
          {c.heroEyebrow && <span className="eyebrow">{c.heroEyebrow}</span>}
          <h1 className="hero-title">
            <Underline text={c.heroTitle} phrase={c.heroUnderline} />
          </h1>
          {c.heroSub && <p className="hero-sub">{c.heroSub}</p>}
          <form action="/mentors" method="get" className="hero-search" role="search">
            <div className="search-field">
              <Icon d={ICONS.search} size={20} />
              <input name="q" aria-label="Search for help" placeholder={c.searchPlaceholder} />
            </div>
            <button type="submit" className="btn btn-primary">
              <span className="hide-mobile">Search mentors</span>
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
              <div className="hero-dots" aria-hidden="true">
                <span />
                <span />
                <span />
                <span />
              </div>
              <ReviewStats count={stats.count} avg={stats.avg} />
            </div>
          )}
        </div>

        <ScrollCue />

        {c.schools.length > 0 && !logoStripShown && (
          <div className="wrap">
            <div className="school-strip">
              <span className="eyebrow">{c.schoolsLabel}</span>
              <div className="school-strip-names">
                {c.schools.map((s, i) => (
                  <b key={i}>{s}</b>
                ))}
              </div>
            </div>
          </div>
        )}
      </section>
    ),

    // Schools picked in Admin -> Website -> Site settings; hidden while empty.
    schoolLogos: settings.mentorSchools.length > 0 && <SchoolMarquee label={settings.mentorSchoolsTitle} schools={settings.mentorSchools} />,

    paths: (
      <section className="home-section">
        <div className="wrap">
          <SectionHead center eyebrow={c.pathsEyebrow} title={<Underline text={c.pathsTitle} phrase={c.pathsUnderline} />} lede={c.pathsText} />
          <div className="grid-3 section-body">
            {c.paths.map((p, i) => (
              <Link key={i} href={safeHref(p.href)} className="path-card">
                <div className={`path-photo soft-bg-${i % 3}`}>
                  {p.photo && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={stripFocus(p.photo)} alt="" loading="lazy" decoding="async" style={{ objectPosition: focusPosition(p.photo) }} />
                  )}
                </div>
                <div className="path-body">
                  <h3>{p.title}</h3>
                  {p.body && <p>{p.body}</p>}
                  {p.button && <span className="link">{p.button}</span>}
                </div>
              </Link>
            ))}
          </div>
        </div>
      </section>
    ),

    // Also on /how-it-works; hidden here by default (lib/pageLayout.ts).
    vetting: <VettingSection c={c} id="vetting" />,

    // Featured mentors (Nov 30 2026): up to four sit still in a row; once
    // there are more, they scroll sideways on their own in a loop (paused
    // on hover, still for "reduce motion"). Each card has a short line from
    // the mentor's bio between the school and the rate.
    featured: mentors.length > 0 && (
        <section className="home-section featured-section">
          <div className="wrap">
            <div className="section-head-row">
              <SectionHead eyebrow={c.featuredEyebrow} title={c.featuredTitle} />
              {c.featuredLink && <Link href="/mentors" className="link">{c.featuredLink}</Link>}
            </div>
          </div>
          {mentors.length > 4 ? (
            <div className="mentor-marquee" style={{ ["--marquee-time" as any]: `${Math.max(30, mentors.length * 7)}s` }}>
              <div className="mentor-marquee-track">
                {[false, true].map((copy) => (
                  <div key={String(copy)} className="mentor-marquee-row" role={copy ? undefined : "list"} aria-label={copy ? undefined : "Featured mentors"} aria-hidden={copy || undefined}>
                    {mentors.map((m) => <MentorTile key={m.id} m={m} logos={logos} copy={copy} />)}
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="wrap">
              {/* Four across on computers; a sideways row with arrows on phones. */}
              <Rail className="featured-row" label="Featured mentors">
                {mentors.map((m) => <MentorTile key={m.id} m={m} logos={logos} />)}
              </Rail>
            </div>
          )}
        </section>
    ),

    // How it works (Nov 2026): rows that open one at a time, picture on
    // the right (components/HowItWorks.tsx). Kept short: vetting and the
    // questions live on /how-it-works, linked under the rows.
    features: c.features.length > 0 && (
      <section className="home-section anchor-target" id="how-it-works">
        <div className="wrap">
          <SectionHead center eyebrow={c.featuresEyebrow} title={<Underline text={c.featuresTitle} phrase={c.featuresUnderline} />} />
          <div className="section-body">
            <HowItWorks
              items={c.features}
              footer={
                c.featuresButton || c.featuresMoreLink ? (
                  <div className="row-wrap how-footer-row">
                    {c.featuresButton && <RoleCta href="/signup" label={c.featuresButton} className="btn btn-primary btn-lg" />}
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
    acceptedList: settings.acceptedSchools.length > 0 && <SchoolColumns label={settings.acceptedTitle} schools={settings.acceptedSchools} />,

    testimonials: wall.length >= REVIEW_WALL_MIN && (
        <section id="reviews" className="wall anchor-target">
          <div className="wrap">
            <SectionHead center eyebrow={c.testimonialsEyebrow} title={c.testimonialsTitle} />
            <div className="section-body">
              <ReviewWall items={wall} rail />
            </div>
          </div>
        </section>
    ),

    // Only once questions are added in Admin -> Website. Shown in full on
    // /how-it-works; hidden here by default (lib/pageLayout.ts).
    faq: <FaqSection title={c.faqTitle} faq={c.faq} />,

    cta: (
      <section className="home-section home-cta">
        <div className="wrap center-head">
          <SectionHead center eyebrow={c.ctaEyebrow} title={c.ctaTitle} lede={c.ctaText} />
          <RoleCta href="/mentors" label={c.ctaButton} className="btn btn-primary btn-lg" />
        </div>
      </section>
    ),
  };

  return (
    <div>
      {MOMENTS.firstVisitIntro && <FirstVisitIntro mentors={mentors.map((m) => ({ id: m.id, name: m.name, photoUrl: m.photoUrl }))} />}
      <PageSections page="home" layout={c.layout} sections={sections} navGap="hero" />
    </div>
  );
}

type Featured = Awaited<ReturnType<typeof getFeaturedMentors>>[number];

function MentorTile({ m, logos, copy }: { m: Featured; logos: Awaited<ReturnType<typeof getSchoolLogos>>; copy?: boolean }) {
  return (
    <Link href={`/mentors/${m.id}`} className="mentor-tile" role={copy ? undefined : "listitem"} tabIndex={copy ? -1 : undefined}>
      <div className="mentor-tile-photo" style={{ background: tintFor(m.id) }}>
        {m.photoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={m.photoUrl} alt={copy ? "" : m.name} loading="lazy" decoding="async" width={320} height={320} sizes="(max-width: 700px) 80vw, 300px" />
        ) : (
          initialsOf(m.name)
        )}
      </div>
      <div className="stack-sm" style={{ gap: 6 }}>
        <div className="between" style={{ alignItems: "baseline" }}>
          <b className="mentor-tile-name">{m.name}</b>
          {/* No "New mentor" tag on the homepage: stars only once there are reviews. */}
          {m.reviewCount > 0 && <Rating avg={m.avgRating} count={m.reviewCount} />}
        </div>
        {credentialLine(m.credential, m.mentorStage) && <span className="mentor-tile-cred">{credentialLine(m.credential, m.mentorStage)}</span>}
        {(m.medicalSchool || mentorRank(m.mentorStage)) && (
          <span className="school-line text-secondary small">
            {m.medicalSchool && <SchoolLogo name={m.medicalSchool} logos={logos} size={24} title={false} fallback={false} />}
            <span>{[mentorRank(m.mentorStage) || mentorStageTag(m.mentorStage), m.medicalSchool].filter(Boolean).join(" · ")}</span>
          </span>
        )}
        {m.summary && <p className="mentor-tile-summary">{m.summary}</p>}
        <ClientSchools schools={m.clientSchools} logos={logos} size={26} max={5} />
        {m.fromRateCents && (
          <span className="text-secondary mentor-tile-rate">
            From <b>{money(m.fromRateCents)}/hr</b>
          </span>
        )}
      </div>
    </Link>
  );
}
