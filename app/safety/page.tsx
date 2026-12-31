import Link from "next/link";
import { PageTop } from "@/components/PageTop";
import { Steps } from "@/components/Steps";

export const metadata = { alternates: { canonical: "/safety" }, title: "Safety Tips", description: "How to stay safe on MentorsMD: pay only on the site, keep messages here and report anything that feels wrong." };

// A short summary (Nov 2026). The rules themselves live in one place, the
// Community guidelines (/community-guidelines); this page links there
// instead of repeating them.
const SHORT_VERSION = [
  { title: "Stay on MentorsMD", body: "Pay, message, meet, write and plan only on MentorsMD, and never share contact info. We can't verify anything that happens somewhere else, and going outside costs students their refund and mentors their payment." },
  { title: "Keep Passwords Private", body: "Never share a password or login, and never ask for one. Real staff have the \"MentorsMD staff\" badge." },
  { title: "Your Essays Are Yours", body: "Anyone offering to write them is putting your application at risk." },
  { title: "Check Every Link", body: "Links in messages open a \"You're leaving MentorsMD\" page first. Don't enter passwords or payment details on a site someone sent you." },
];

export default function SafetyPage() {
  return (
    <div className="wrap public-page">
      <PageTop eyebrow="Trust & Safety" title="Safety Tips">
        <p>A few habits that keep your application, your money and your accounts safe.</p>
        <p>The full rules every student and mentor follows are in our community guidelines.</p>
        <Link href="/community-guidelines" className="btn btn-primary">Community Guidelines</Link>
      </PageTop>
      <Steps steps={SHORT_VERSION} />
      <div className="paint-frame paint-rose paint-box">
        <h2>Something Feels Wrong?</h2>
        <p>
          Use <b>Report</b> in the conversation (the ⋯ menu, or Report under a message) or on the person&apos;s profile, or <b>Report Review</b> under a review. You can also block them, so neither of you can message the other. For a problem with an order, open the order and use &ldquo;Report a Problem&rdquo;: payment stays held while our team looks into it. If you&apos;re in danger, contact local emergency services first.
        </p>
        <Link href="/contact" className="btn btn-ghost-line">Contact Us</Link>
      </div>
    </div>
  );
}
