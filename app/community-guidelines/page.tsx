import { currentDoc } from "@/lib/legal";
import { LegalPage } from "@/components/LegalBody";
import Link from "next/link";
import { PageTop } from "@/components/PageTop";
import { MENTOR_AGREEMENT_POINTS } from "@/lib/agreement";

export const metadata = { alternates: { canonical: "/community-guidelines" }, title: "Community Guidelines", description: "The rules every MentorsMD student and mentor follows, including that mentors never write essays for students." };

const SECTIONS: { title: string; points: string[] }[] = [
  {
    title: "Your Work Stays Your Own",
    points: [
      "Mentors give feedback, ideas, edits and guidance. They never write essays, personal statements, secondaries or activity descriptions for a student.",
      "Students never ask a mentor to write their application or take a test (MCAT, CASPer, PREview) for them.",
      "Schools treat ghostwritten applications as dishonest. It can cost a student their seat, and a mentor their own standing.",
    ],
  },
  {
    title: "Keep Everything on MentorsMD",
    points: [
      "All calls, messages, writing, file sharing, planning and payments between a student and a mentor happen on the MentorsMD website or app.",
      "Never share or ask for personal contact info: no phone numbers, email addresses or social media.",
      "Don't use Google Docs, Google Sheets, Word, Zoom, text or email to work together. Students can copy or upload a draft they already have; from then on, the work happens here.",
      "If a mentor goes outside MentorsMD, they forfeit their payment for that student's package. If it happens more than once, they're removed from MentorsMD.",
      "If a student goes outside MentorsMD, or tries to, they won't get a refund or any credit.",
      "Our team settles disputes using what's on MentorsMD. We can't verify anything that happens somewhere else.",
      "If someone asks you to move outside, say no and use Report. Reporting it doesn't count against you.",
      "Pay only through MentorsMD. Every hour is logged on the site, and if something goes wrong our team can step in, which is what protects you.",
      "Don't move to Venmo, Zelle, PayPal, Cash App, cash or any other payment, and don't offer or accept discounts for paying outside.",
    ],
  },
  {
    title: "Protect Your Accounts",
    points: [
      "Never share a password or login, and never ask for one: AMCAS, AACOMAS, TMDSAS, email or anything else. Nobody at MentorsMD will ever ask for it.",
      "MentorsMD staff are marked with a \"MentorsMD staff\" badge. Names like Admin or Support are reserved, so be careful with anyone who claims to be staff without the badge.",
      "Links in messages open a \"You're leaving MentorsMD\" page first. Don't enter passwords or payment details on a site someone sent you.",
    ],
  },
  {
    title: "Be Respectful",
    points: [
      "No harassment, threats, slurs or hateful language. Messages with slurs or threats are not delivered.",
      "No sexual or otherwise inappropriate messages.",
      "Honest, direct feedback is welcome. Personal attacks are not.",
    ],
  },
  {
    title: "Be Reliable",
    points: [
      "Mentors reply within 24 hours, deliver what their package describes in a reasonable time and show up to booked calls.",
      "Students give mentors what they need (drafts, deadlines, context) and show up to booked calls.",
    ],
  },
];

// Once a version is published in Admin -> Legal, it replaces the built-in
// text below (#99, #103).
export const dynamic = "force-dynamic";

export default async function CommunityGuidelinesPage() {
  const doc = await currentDoc("COMMUNITY_GUIDELINES");
  if (doc) return <LegalPage eyebrow="Trust & Safety" current="/community-guidelines" title={doc.title} version={doc.version} publishedAt={doc.publishedAt} body={doc.body} />;
  return <BuiltInCommunityGuidelinesPage />;
}

function Rule({ title, open, children }: { title: string; open?: boolean; children: React.ReactNode }) {
  return (
    <details className="rule-details is-light" open={open || undefined}>
      <summary>
        <span>{title}</span>
        <em aria-hidden="true">Details</em>
      </summary>
      {children}
    </details>
  );
}

function BuiltInCommunityGuidelinesPage() {
  return (
    <div className="wrap public-page">
      <PageTop eyebrow="Trust & Safety" title="Community Guidelines">
        <p>MentorsMD works because students can trust their mentors and mentors can trust their students. These rules apply to everyone.</p>
      </PageTop>
      <div className="rule-list">
        {SECTIONS.map((s, i) => (
          <Rule key={s.title} title={s.title} open={i === 0}>
            <ul>{s.points.map((p) => <li key={p}>{p}</li>)}</ul>
          </Rule>
        ))}
        <Rule title="The Mentor Agreement">
          <p>Every mentor accepts this when they join and each time they publish a package:</p>
          <ul>{MENTOR_AGREEMENT_POINTS.map((p) => <li key={p}>{p}</li>)}</ul>
        </Rule>
        <Rule title="How We Keep MentorsMD Safe">
          <p>
            Messages, files and delivery notes are checked automatically for things like slurs, threats, off-site payment, ghostwriting
            requests and requests for passwords, and our team may review conversations when something is flagged or reported. Breaking these
            guidelines can lead to a warning, a paused account or removal from MentorsMD. See our <Link href="/terms" className="link">Terms</Link> and{" "}
            <Link href="/privacy" className="link">Privacy Policy</Link>.
          </p>
          <p>
            See something wrong? Use <b>Report</b> in the conversation or on the person&apos;s profile, or <Link href="/contact" className="link">contact us</Link>. More in our{" "}
            <Link href="/safety" className="link">safety tips</Link> (the short version).
          </p>
        </Rule>
      </div>
    </div>
  );
}
