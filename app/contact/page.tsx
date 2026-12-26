import Link from "next/link";
import { Icon, ICONS } from "@/components/ui";
import { getSiteContent } from "@/lib/siteContentStore";
import { PageTop } from "@/components/PageTop";
import { paragraphs } from "@/lib/siteContent";
import { ContactForm } from "@/components/ContactForm";
import { PageSections } from "@/components/website/PageSections";

export const metadata = { alternates: { canonical: "/contact" }, title: "Contact Us", description: "Questions about MentorsMD, an order or becoming a mentor? Send us a message and we usually reply within one business day." };

// The email, phone and text are edited in Admin -> Website. Their defaults
// come from NEXT_PUBLIC_CONTACT_EMAIL / NEXT_PUBLIC_CONTACT_PHONE in Vercel
// (lib/siteContent.ts). The phone card only shows when a number is set.
// The message form saves a lead (Admin -> Leads) and emails the team.
export default async function ContactPage(props: { searchParams: Promise<{ topic?: string }> }) {
  const searchParams = await props.searchParams;
  const c = await getSiteContent("contact");
  const EMAIL = c.email;
  const PHONE = c.phone;
  const mentor = searchParams?.topic === "mentor";
  const subject = mentor ? "Mentor application" : "Question for MentorsMD";
  // Sections by id (lib/pageLayout.ts), in the order set in Admin -> Website -> Layout.
  const sections: Record<string, React.ReactNode> = {
    intro: (
      <>
        <PageTop eyebrow={c.eyebrow} title={mentor ? c.mentorTitle : c.title}>
          {paragraphs(mentor ? c.mentorIntro : c.intro).map((p, i) => <p key={i}>{p}</p>)}
        </PageTop>
        {mentor && (
          <Link href="/become-a-mentor#apply" className="card card-tint row" style={{ gap: 16 }}>
            <span className="icon-dot icon-dot-white"><Icon d={ICONS.doc} /></span>
            <span className="stack-sm grow" style={{ gap: 2 }}>
              <b>Apply to Mentor</b>
              <span className="text-secondary">Fill in the application form (takes about 5 minutes)</span>
            </span>
            <Icon d={ICONS.arrow} />
          </Link>
        )}
        {mentor && <p className="text-secondary contact-before">Questions before you apply? Get in touch:</p>}
      </>
    ),
    // A single line instead of a big card for one address (Nov 2026).
    details: (
      <p className="contact-details">
        Prefer email? Write to <a href={`mailto:${EMAIL}?subject=${encodeURIComponent(subject)}`} className="link">{EMAIL}</a>
        {PHONE && (
          <>
            {" "}or call <a href={`tel:${PHONE.replace(/[^\d+]/g, "")}`} className="link">{PHONE}</a>
          </>
        )}
        .
      </p>
    ),
    form: (
      <div className="contact-form" data-dark>
        <ContactForm title={c.formTitle} intro={c.formIntro} success={c.formSuccess} defaultTopic={mentor ? "MENTOR" : "STUDENT"} />
      </div>
    ),
    // "Other questions" (order help, mentor applications). On wide screens it
    // sits beside the form on the same dark band (.contact-grid in public.css).
    orderBox: !mentor && (
      <div className="contact-other" data-dark>
        <h2 className="section-title">Other Questions</h2>
        <ol className="plain-steps">
          <li>
            <b>{c.orderTitle}</b>
            {c.orderText && <> {c.orderText}</>}
          </li>
          <li>
            <b>{c.mentorBoxTitle}</b> {c.mentorBoxBefore} <Link href="/become-a-mentor#apply" className="link">{c.mentorBoxLink}</Link> {c.mentorBoxAfter}
          </li>
        </ol>
      </div>
    ),
  };
  return (
    <div className={`wrap contact-grid${mentor ? " is-solo" : ""}`}>
      <PageSections page="contact" layout={c.layout} sections={sections} contained unit={20} />
    </div>
  );
}
