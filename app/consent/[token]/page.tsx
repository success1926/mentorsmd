import Link from "next/link";
import "@/app/styles/parent.css";
import { AuthShell } from "@/components/AuthShell";
import { consentByToken } from "@/lib/minors";
import { docOrDefault } from "@/lib/legal";
import { LegalBody } from "@/components/LegalBody";
import { ConsentForm } from "./ConsentForm";

export const dynamic = "force-dynamic";
export const metadata = { title: "Parental Consent", robots: { index: false } };

// The page a parent or guardian opens from the consent email (#108): the
// Terms and the Parental Consent form, then a typed full name as their
// e-signature. The link works for 7 days.
export default async function ConsentPage(props: { params: Promise<{ token: string }> }) {
  const params = await props.params;
  const consent = await consentByToken(params.token);
  const valid = consent && consent.status === "PENDING" && consent.expiresAt > new Date() && !!consent.user.minorStatus;

  if (!valid) {
    const done = consent?.status === "CONSENTED";
    return (
      <AuthShell title="For Parents and Guardians" body="Students under 18 need your consent before they can use MentorsMD." paint="rose">
        <div className="pr-msg">
          <span className="eyebrow">For Parents and Guardians</span>
          <h1 className="auth-title">{done ? "Consent Already Given" : "This Link Isn't Valid Any More"}</h1>
          <p className="text-secondary">
            {done
              ? "Thank you, your consent is already recorded. We emailed you a private link to see your student's orders and calls."
              : "Consent links work for 7 days and only the newest one works. Ask your student to send a new one from their MentorsMD account, or contact us."}
          </p>
          <Link href="/contact" className="link">Contact Us</Link>
        </div>
      </AuthShell>
    );
  }

  const [terms, form] = await Promise.all([docOrDefault("TERMS"), docOrDefault("PARENTAL_CONSENT")]);
  const age = consent.user.dateOfBirth ? Math.floor((Date.now() - consent.user.dateOfBirth.getTime()) / (365.25 * 86400_000)) : null;

  return (
    <AuthShell
      title="Your OK Comes First"
      body={`${consent.user.name} can't message mentors or book anything until you consent.`}
      paint="rose"
      steps={[
        { title: "Read the Consent Form", text: "What you're agreeing to." },
        { title: "Read the Terms", text: "The rules for using MentorsMD." },
        { title: "Sign", text: "Type your full name. It takes a minute." },
      ]}
    >
      <div className="pr-consent">
        <div>
          <span className="eyebrow">For Parents and Guardians</span>
          <h1>Consent for {consent.user.name}</h1>
          <p className="lede">
            {consent.user.name}{age !== null ? ` (age ${age})` : ""} created a student account on MentorsMD and listed you, {consent.parentName}, as their parent or guardian.
            Please read the form and our Terms, then sign below.
          </p>
        </div>

        <section className="pr-step">
          <h2><span aria-hidden="true">1</span>{form.title}{form.version > 0 && <small>Version {form.version}</small>}</h2>
          {form.body && (
            <div className="pr-read is-full">
              <LegalBody body={form.body} />
            </div>
          )}
        </section>

        <section className="pr-step">
          <h2><span aria-hidden="true">2</span>{terms.title}{terms.version > 0 && <small>Version {terms.version}</small>}</h2>
          {terms.body ? (
            <div className="pr-read" tabIndex={0} role="region" aria-label={terms.title}>
              <LegalBody body={terms.body} />
            </div>
          ) : (
            <p className="text-secondary">
              Read the <Link href="/terms" target="_blank" className="link">Terms of Service</Link> and <Link href="/privacy" target="_blank" className="link">Privacy Policy</Link> (they open in a new tab).
            </p>
          )}
        </section>

        <ConsentForm token={params.token} studentName={consent.user.name} expiresAt={consent.expiresAt.toISOString()} />
      </div>
    </AuthShell>
  );
}
