"use client";

import { tagManagerLoaded } from "@/components/GoogleTagManager";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { signIn, useSession } from "next-auth/react";
import { logOut } from "@/components/TopNav";
import Link from "next/link";
import { AuthShell } from "@/components/AuthShell";
import { MentorWelcome } from "@/components/Moments";
import { browserTimeZone } from "@/lib/tz";
import { Honeypot, useRecaptcha, RecaptchaNotice } from "@/components/FormGuards";
import { MentorAgreement } from "@/components/MentorAgreement";
import { RulesStep } from "@/components/OnsiteRules";
import { RULES_COPY } from "@/lib/onsiteRules";
import { MedicalSchoolPicker } from "@/components/MedicalSchoolPicker";
import { useSwitchSide } from "@/components/SwitchSide";
import { UNDERGRAD_SCHOOL_MAX, ownSchoolLabel } from "@/lib/options";

// useSearchParams() requires a Suspense boundary around it for Next.js's
// production build to prerender this page correctly - this wrapper is
// the fix; all the real logic lives in OnboardCoachForm below, unchanged.
export default function OnboardCoachPage() {
  return (
    <Suspense fallback={<div className="page-narrow text-muted">Loading…</div>}>
      <OnboardCoachForm />
    </Suspense>
  );
}

function OnboardCoachForm() {
  const params = useSearchParams();
  const router = useRouter();
  const code = params.get("code") || "";
  const emailFromLink = params.get("email") || "";

  const [email] = useState(emailFromLink);
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [credential, setCredential] = useState("");
  const [bio, setBio] = useState("");
  const [medicalSchool, setMedicalSchool] = useState("");
  // Applied as an undergrad (BS/MD), gap year or other: their own school;
  // the medical school is optional.
  const [undergrad, setUndergrad] = useState(false);
  const [appStage, setAppStage] = useState("");
  const [undergradSchool, setUndergradSchool] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const { data: session, status } = useSession();
  const [trap, setTrap] = useState("");
  const [step, setStep] = useState(1); // 2: "Keep Everything on MentorsMD" and the agreements
  // Already a student with the invited email (lib/sides.ts): they log in to
  // accept, and get a mentor side on that same login. No new password.
  const [hasAccount, setHasAccount] = useState(false);
  const role = (session?.user as any)?.role;
  const sameEmail = !!emailFromLink && (session?.user?.email || "").toLowerCase() === emailFromLink.toLowerCase();
  const asStudent = status === "authenticated" && role === "BUYER" && sameEmail;
  const switchTo = useSwitchSide();
  const here = `/become-a-mentor/join?${new URLSearchParams({ code, email: emailFromLink })}`;
  const recaptcha = useRecaptcha();
  // The published Mentor Agreement (Admin -> Legal), if there is one.
  const [agreementDoc, setAgreementDoc] = useState<any>(null);
  // Medical school from their application, when there is one (#85).
  useEffect(() => {
    if (!code || !emailFromLink) return;
    fetch(`/api/invites/prefill?${new URLSearchParams({ code, email: emailFromLink })}`)
      .then((r) => r.json())
      .then((d) => {
        setHasAccount(!!d.hasAccount);
        if (d.name) setName((cur) => cur || d.name);
        if (d.medicalSchool) setMedicalSchool((cur) => cur || d.medicalSchool);
        if (d.undergradSchool) {
          setUndergrad(true);
          setAppStage(d.stage || "");
          setUndergradSchool((cur) => cur || d.undergradSchool);
        }
      })
      .catch(() => {});
  }, [code, emailFromLink]);
  useEffect(() => {
    fetch("/api/legal/current").then((r) => r.json()).then((d) => setAgreementDoc(d.mentorAgreement || null)).catch(() => {});
  }, []);

  // A student halfway through logging in: their code first, then back here.
  if (status === "authenticated" && code && sameEmail && role === "BUYER_2FA") {
    return (
      <AuthShell title="Mentor the Next Class of Doctors" body="Mentoring on MentorsMD is by invitation from our senior team." paint="rose">
        <div className="stack">
          <h1 className="auth-title">Finish Logging In</h1>
          <p className="text-secondary">Enter your 2-step code, then you can accept your mentor invite.</p>
          <div className="row"><Link className="btn btn-primary" href={`/two-step?next=${encodeURIComponent(here)}`}>Enter My Code</Link></div>
        </div>
      </AuthShell>
    );
  }

  // Someone is already logged in on this browser (often the admin who sent
  // the invite, testing it). They need to log out to create the mentor account.
  if (status === "authenticated" && code && !loading && !asStudent) {
    return (
      <AuthShell title="Mentor the Next Class of Doctors" body="Mentoring on MentorsMD is by invitation from our senior team." paint="rose">
        <div className="stack">
          <h1 className="auth-title">You&apos;re Already Logged In</h1>
          <p className="text-secondary">
            You&apos;re logged in as <b>{session?.user?.name || session?.user?.email}</b>
            {session?.user?.email ? ` (${session.user.email})` : ""}. Log out to accept this mentor invite
            {emailFromLink ? ` for ${emailFromLink}` : ""}.
          </p>
          <div className="row">
            <button className="btn btn-primary" onClick={() => logOut(window.location.pathname + window.location.search)}>Log Out and Continue</button>
          </div>
        </div>
      </AuthShell>
    );
  }

  if (!code || !emailFromLink) {
    return (
      <AuthShell title="Mentor the Next Class of Doctors" body="Mentoring on MentorsMD is by invitation from our senior team." paint="rose">
        <div className="stack">
          <h1 className="auth-title">Missing Invite Link</h1>
          <p className="text-secondary">This page only works from the invite email our team sends you. Open the link in that email to set up your profile.</p>
          <p className="text-secondary">
            Looking for help with your own application? <Link href="/signup" className="link">Create a Student Account</Link>
          </p>
        </div>
      </AuthShell>
    );
  }

  if (hasAccount && status === "unauthenticated" && !loading) {
    return (
      <AuthShell title="Mentor the Next Class of Doctors" body="Mentoring on MentorsMD is by invitation from our senior team." paint="rose">
        <div className="stack">
          <h1 className="auth-title">Log In to Accept Your Invite</h1>
          <p className="text-secondary">
            You already have a student account with <b>{emailFromLink}</b>. Log in the way you usually do and we&apos;ll add a mentor side to it. Your student account stays as it is, and you can switch between the two.
          </p>
          <div className="row"><Link className="btn btn-primary" href={`/login?callbackUrl=${encodeURIComponent(here)}`}>Log In</Link></div>
        </div>
      </AuthShell>
    );
  }

  async function join() {
    setLoading(true);
    setError("");
    // The button stays "loading" only while we move on to the next page; any
    // failure (including no connection or reCAPTCHA not loading) frees it.
    let leaving = false;
    try {
      const res = await fetch("/api/signup/seller", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code, email, password, name, credential, bio, medicalSchool, undergradSchool, timeZone: browserTimeZone(),
          agreement: true, rules: true, website: trap, recaptchaToken: await recaptcha("mentor_signup"),
        }),
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        if (data.code === "LOGIN_FIRST") setHasAccount(true);
        setError(data.error || "Something went wrong");
        return;
      }

      leaving = true;
      // A student who just got a mentor side: open it.
      if (data.added) {
        if (!(await switchTo("SELLER", "/dashboard/profile"))) window.location.assign("/dashboard");
        return;
      }
      // The account exists now; if logging in fails, the profile page sends them to log in.
      try {
        await signIn("credentials", { email, password, recaptchaToken: (await recaptcha("login")) || "", redirect: false });
      } catch {}
      // First stop for a brand-new mentor: the profile steps (photo first).
      if (tagManagerLoaded()) return window.location.assign("/dashboard/profile");
      router.push("/dashboard/profile");
      router.refresh();
    } catch {
      setError("Couldn't reach MentorsMD. Check your connection and try again.");
    } finally {
      if (!leaving) setLoading(false);
    }
  }

  if (step === 2) {
    return (
      <AuthShell title={RULES_COPY.SELLER.sideTitle} body={RULES_COPY.SELLER.side}>
        <RulesStep role="SELLER" submitLabel="Join as a Mentor" busyLabel="Setting Up…" busy={loading} error={error} onBack={() => { setError(""); setStep(1); }} onAccept={join}>
          <MentorAgreement doc={agreementDoc} />
        </RulesStep>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Welcome to MentorsMD"
      body="Our senior team vetted you before sending this invite. Here's what's ahead."
      steps={[
        { title: "Create Your Account", text: asStudent ? "Your name and school. You're here." : "Your name, school and password. You're here." },
        { title: "Finish Your Profile", text: "Photo, bio and what you help with. Each step saves on its own." },
        { title: "Set Your Rate and Packages", text: "One hourly rate, hour packs and a bigger package." },
        { title: "Add Your Call Hours and Payouts", text: "When students can book you, and where you're paid." },
      ]}
    >
      <div className="stack" style={{ gap: 14 }}>
        <MentorWelcome />
        <div className="stack-sm">
          <span className="text-muted small">Step 1 of 2</span>
          <h1 className="page-title">Set Up Your Mentor Profile</h1>
          <span className="badge badge-brand badge-wrap" style={{ alignSelf: "flex-start" }}>Invite for {email}</span>
        </div>
        <form onSubmit={(e) => { e.preventDefault(); setError(""); setStep(2); }} className="stack join-form" style={{ gap: 0 }}>
          <h2 className="join-group">About You</h2>
          <label className="field"><span className="field-label">Full Name</span>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} /></label>
          <label className="field"><span className="field-label">Credential</span>
            <input className="input" placeholder={appStage === "GAP_YEAR" ? "e.g. Gap year, starting at [school] in 2027" : appStage === "OTHER" ? "e.g. PhD candidate at [school]" : undergrad ? "e.g. BS/MD junior" : "e.g. MS3, PGY-2 IM"} value={credential} onChange={(e) => setCredential(e.target.value)} /></label>
          {undergrad ? (
            <>
              <label className="field"><span className="field-label">{ownSchoolLabel(appStage)}</span>
                <input className="input" maxLength={UNDERGRAD_SCHOOL_MAX} value={undergradSchool} onChange={(e) => setUndergradSchool(e.target.value)} /></label>
              <MedicalSchoolPicker label="Medical School (Optional)" value={medicalSchool} onChange={setMedicalSchool} help={appStage === "GAP_YEAR" ? "If you've been accepted." : appStage === "OTHER" ? "If you have one." : "The medical school your BS/MD program leads to."} />
            </>
          ) : (
            <MedicalSchoolPicker value={medicalSchool} onChange={setMedicalSchool} required help="Filled in from your application when we have it. Start typing to pick from the list; not listed? Type its full name." />
          )}
          <label className="field"><span className="field-label">Short Bio (Optional)</span>
            <textarea className="input" maxLength={3000} placeholder="Where you are on your path, what you help with, and what you went through to get in." value={bio} onChange={(e) => setBio(e.target.value)} /></label>
          <h2 className="join-group">Your Account</h2>
          {asStudent ? (
            <p className="text-secondary" style={{ marginBottom: 14 }}>
              This adds a mentor side to the login you&apos;re using now. Your student account stays as it is, and you switch between the two from the menu. Mentors confirm logins with a 2-step code, so from now on you&apos;ll need one for both sides.
            </p>
          ) : (
            <label className="field"><span className="field-label">Set a Password</span>
              <input className="input" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
              <span className="field-help">At least 8 characters.</span></label>
          )}
          <Honeypot value={trap} onChange={setTrap} />
          {error && <div role="alert" className="alert alert-danger" style={{ marginBottom: 14 }}>{error}</div>}
          <button className="btn btn-primary btn-lg btn-block" disabled={!name || !credential || !(undergrad ? undergradSchool : medicalSchool).trim() || (!asStudent && password.length < 8)}>
            Continue
          </button>
          <RecaptchaNotice />
        </form>
      </div>
    </AuthShell>
  );
}
