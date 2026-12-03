"use client";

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
import { MedicalSchoolPicker } from "@/components/MedicalSchoolPicker";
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
  const [agreed, setAgreed] = useState(false);
  const recaptcha = useRecaptcha();
  // The published Mentor Agreement (Admin -> Legal), if there is one.
  const [agreementDoc, setAgreementDoc] = useState<any>(null);
  // Medical school from their application, when there is one (#85).
  useEffect(() => {
    if (!code || !emailFromLink) return;
    fetch(`/api/invites/prefill?${new URLSearchParams({ code, email: emailFromLink })}`)
      .then((r) => r.json())
      .then((d) => {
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

  // Someone is already logged in on this browser (often the admin who sent
  // the invite, testing it). They need to log out to create the mentor account.
  if (status === "authenticated" && code && !loading) {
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

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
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
          agreement: agreed, website: trap, recaptchaToken: await recaptcha("mentor_signup"),
        }),
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setError(data.error || "Something went wrong");
        return;
      }

      leaving = true;
      // The account exists now; if logging in fails, the profile page sends them to log in.
      try {
        await signIn("credentials", { email, password, recaptchaToken: (await recaptcha("login")) || "", redirect: false });
      } catch {}
      // First stop for a brand-new mentor: the profile steps (photo first).
      router.push("/dashboard/profile");
      router.refresh();
    } catch {
      setError("Couldn't reach MentorsMD. Check your connection and try again.");
    } finally {
      if (!leaving) setLoading(false);
    }
  }

  return (
    <AuthShell
      title="Welcome to MentorsMD"
      body="Our senior team vetted you before sending this invite. Here's what's ahead."
      steps={[
        { title: "Create Your Account", text: "Your name, school and password. You're here." },
        { title: "Finish Your Profile", text: "Photo, bio and what you help with. Each step saves on its own." },
        { title: "Set Your Rate and Packages", text: "One hourly rate, hour packs and a bigger package." },
        { title: "Add Your Call Hours and Payouts", text: "When students can book you, and where you're paid." },
      ]}
    >
      <div className="stack" style={{ gap: 14 }}>
        <MentorWelcome />
        <div className="stack-sm">
          <h1 className="page-title">Set Up Your Mentor Profile</h1>
          <span className="badge badge-brand" style={{ alignSelf: "flex-start" }}>Invite for {email}</span>
        </div>
        <form onSubmit={handleSubmit} className="stack join-form" style={{ gap: 0 }}>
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
          <label className="field"><span className="field-label">Set a Password</span>
            <input className="input" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            <span className="field-help">At least 8 characters.</span></label>
          <MentorAgreement checked={agreed} onChange={setAgreed} doc={agreementDoc} />
          <Honeypot value={trap} onChange={setTrap} />
          {error && <div role="alert" className="alert alert-danger" style={{ marginBottom: 14 }}>{error}</div>}
          <button className="btn btn-primary btn-lg btn-block" disabled={loading || !name || !credential || !(undergrad ? undergradSchool : medicalSchool).trim() || password.length < 8 || !agreed}>
            {loading ? "Setting Up…" : "Create My Profile"}
          </button>
          <RecaptchaNotice />
        </form>
      </div>
    </AuthShell>
  );
}
