import Link from "next/link";
import { paragraphs } from "@/lib/siteContent";
import { getSiteContent } from "@/lib/siteContentStore";
import { getSchoolLogos } from "@/lib/schoolLogos";
import { SeniorPeople, seniorPeople } from "@/components/SeniorPeople";
import { PageTop } from "@/components/PageTop";
import { PageSections } from "@/components/website/PageSections";
import { SchoolMarquee } from "@/components/SchoolMarquee";

export const metadata = { alternates: { canonical: "/senior-team" }, title: "Our Senior Team", description: "Meet the MentorsMD senior team, who interview every mentor before they are invited to work with students." };

// The people who interview every mentor before they're invited. Names,
// photos and bios are edited in Admin -> Website (defaults: SENIOR_TEAM in
// lib/content.ts, via lib/siteContent.ts). The old /founders address
// redirects here (next.config.js). One person after another, with the full bio.
export default async function SeniorTeamPage() {
  const [c, settings, logos] = await Promise.all([getSiteContent("seniorTeam"), getSiteContent("siteSettings"), getSchoolLogos()]);
  // Sections by id (lib/pageLayout.ts), in the order set in Admin -> Website -> Layout.
  const sections: Record<string, React.ReactNode> = {
    intro: (
      <PageTop eyebrow={c.eyebrow} title={c.title}>
        {paragraphs(c.intro).map((p, i) => <p key={i}>{p}</p>)}
      </PageTop>
    ),
    people: <SeniorPeople people={seniorPeople(c.people)} logos={logos} />,
    // Schools picked in Admin -> Website -> Site settings; hidden while empty.
    trainedAt: settings.trainedAt.length > 0 && <SchoolMarquee label={settings.trainedAtTitle} schools={settings.trainedAt} contained />,
    cta: (
      <div className="paint-frame paint-rose paint-box">
        <h2>{c.ctaTitle}</h2>
        {c.ctaText && <p>{c.ctaText}</p>}
        <Link href="/become-a-mentor#apply" className="btn btn-ghost-line">{c.ctaButton}</Link>
      </div>
    ),
  };
  return (
    <div className="wrap public-page">
      <PageSections page="seniorTeam" layout={c.layout} sections={sections} contained unit={24} />
    </div>
  );
}
