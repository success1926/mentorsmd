import { Vetted } from "@/components/ui";
import { PageTop } from "@/components/PageTop";
import { PaintPicture } from "@/components/PaintFrame";
import { paragraphs } from "@/lib/siteContent";
import { Steps } from "@/components/Steps";
import { MentorApplicationForm } from "@/components/MentorApplicationForm";
import { getSiteContent } from "@/lib/siteContentStore";
import { PageSections } from "@/components/website/PageSections";
import { SchoolMarquee } from "@/components/SchoolMarquee";

export const metadata = { alternates: { canonical: "/become-a-mentor" }, title: "Become a Mentor", description: "Med students, residents, gap-year students and BS/MD undergrads: mentor the next class of doctors on MentorsMD. Set your own hourly rate; every mentor is interviewed by our senior team." };

// The application form sits on this page (#apply); the old
// /become-a-mentor/apply address redirects here (next.config.js). The text
// is edited in Admin -> Website (defaults in lib/siteContent.ts).
export default async function BecomeMentorPage() {
  const [c, settings] = await Promise.all([getSiteContent("becomeMentor"), getSiteContent("siteSettings")]);
  // Sections by id (lib/pageLayout.ts), in the order set in Admin -> Website -> Layout.
  const sections: Record<string, React.ReactNode> = {
    intro: (
      <section className="wrap">
        <PageTop eyebrow={c.eyebrow || <Vetted />} title={c.title}>
          {paragraphs(c.intro).map((p, i) => <p key={i}>{p}</p>)}
          <a href="#apply" className="btn btn-primary">{c.applyButton}</a>
        </PageTop>
        <PaintPicture src={c.image} alt={c.imageAlt} priority />
      </section>
    ),
    // Same strip as the Homepage (Admin -> Website -> Site settings); hidden while empty.
    schoolLogos: settings.mentorSchools.length > 0 && <SchoolMarquee label={settings.mentorSchoolsTitle} schools={settings.mentorSchools} />,
    perks: (
      <section className="home-section">
        <div className="wrap">
          <h2 className="section-title">Why Mentor on MentorsMD</h2>
          <div className="rule-rows">
            {c.perks.map((p, i) => (
              <div key={i}>
                <h3>{p.title}</h3>
                {p.body && <p>{p.body}</p>}
              </div>
            ))}
          </div>
        </div>
      </section>
    ),
    // How to join + the form on a dark band: the steps on the left, the form on the right.
    apply: (
      <section id="apply" className="dark-band form-band anchor-target" data-dark>
        <div className="wrap form-band-cols">
          <div>
            <h2 className="section-title">{c.applyTitle}</h2>
            {c.applyText && <p className="on-dark">{c.applyText}</p>}
            {c.steps.length > 0 && (
              <>
                {c.howTitle && <h3 className="form-band-sub">{c.howTitle}</h3>}
                <Steps steps={c.steps} variant="list" />
              </>
            )}
            {c.inviteNote && <p className="on-dark form-band-note">{c.inviteNote}</p>}
          </div>
          <MentorApplicationForm />
        </div>
      </section>
    ),
  };
  return (
    <div>
      <PageSections page="becomeMentor" layout={c.layout} sections={sections} unit={24} />
    </div>
  );
}
