import type { Metadata } from "next";
import Link from "next/link";
import { VettingSection } from "@/components/VettingSection";
import { FaqSection } from "@/components/FaqSection";
import { SafetyBand } from "@/components/SafetyBand";
import { PageTop } from "@/components/PageTop";
import { PaintPicture } from "@/components/PaintFrame";
import { CloseBand } from "@/components/FooterClose";
import { Steps } from "@/components/Steps";
import { paragraphs } from "@/lib/siteContent";
import { getSiteContent } from "@/lib/siteContentStore";
import { PageSections } from "@/components/website/PageSections";

export const metadata: Metadata = { alternates: { canonical: "/how-it-works" },
  title: "How It Works",
  description: "Find a vetted mentor, message them or book a free 15-minute intro call, then buy hours at their rate. Every hour is logged.",
};

// What MentorsMD is and how booking works. The intro, steps, protection
// points and closing box are edited in Admin -> Website -> How it works;
// the vetting panel and the questions come from Admin -> Website ->
// Homepage, so they stay the same on both pages.

export default async function HowItWorksPage() {
  const [c, home] = await Promise.all([getSiteContent("howItWorks"), getSiteContent("home")]);
  // Each section by its id in lib/pageLayout.ts, shown in the order set in
  // Admin -> Website -> How it works -> Layout.
  const sections: Record<string, React.ReactNode> = {
    intro: (
      <section className="wrap">
        <PageTop eyebrow={c.eyebrow} title={c.title}>
          {paragraphs(c.intro).map((p, i) => <p key={i}>{p}</p>)}
          <Link href="/mentors" className="btn btn-primary">Browse Mentors</Link>
        </PageTop>
        <PaintPicture src={c.image} alt={c.imageAlt} priority />
      </section>
    ),

    steps: c.steps.length > 0 && (
      <section className="home-section">
        <div className="wrap">
          {c.stepsEyebrow && <span className="eyebrow">{c.stepsEyebrow}</span>}
          {c.stepsTitle && <h2 className="section-title">{c.stepsTitle}</h2>}
          <Steps steps={c.steps} />
        </div>
      </section>
    ),

    // The text is edited on the Homepage.
    vetting: <VettingSection c={home} id="vetting" />,

    protection: <SafetyBand c={c} id="protection" more="both" />,

    // Same questions as the homepage (edited there).
    faq: <FaqSection title={home.faqTitle} faq={home.faq} />,

    // The one closing call to action.
    cta: (
      <section className="dark-band close-section" data-dark>
        <div className="wrap">
          <CloseBand eyebrow={c.ctaEyebrow} title={c.ctaTitle} text={c.ctaText}>
            <Link href="/mentors" className="btn btn-primary">Browse Mentors</Link>
            <Link href="/become-a-mentor" className="btn btn-ghost-line">Become a Mentor</Link>
          </CloseBand>
        </div>
      </section>
    ),
  };

  return (
    <div>
      <PageSections page="howItWorks" layout={c.layout} sections={sections} />
    </div>
  );
}
