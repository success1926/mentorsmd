"use client";

import { useEffect, useState } from "react";
import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { AuthShell, GoogleButton } from "@/components/AuthShell";
import { tagManagerLoaded } from "@/components/GoogleTagManager";
import { Alert, Field } from "@/components/ui";
import { postJson } from "@/lib/postJson";
import { browserTimeZone } from "@/lib/tz";
import { Honeypot, useRecaptcha, RecaptchaNotice } from "@/components/FormGuards";
import { ADULT_AGE, MIN_AGE, UNDER_13_MESSAGE, ageOn, parseDob } from "@/lib/legalKinds";
import { EMPTY_PARENT, ParentFields, parentComplete } from "@/components/SignupFields";
import { RulesStep } from "@/components/OnsiteRules";
import { RULES_COPY } from "@/lib/onsiteRules";

// Where they were going before signing up (e.g. a mentor's profile, from
// the login page's "Create a free account"). Same-site paths only.
function safeCallback() {
  if (typeof window === "undefined") return "";
  const cb = new URLSearchParams(window.location.search).get("callbackUrl") || "";
  return cb.startsWith("/") && !cb.startsWith("//") ? cb : "";
}
const withNext = (base: string) => {
  const cb = safeCallback();
  return cb ? `${base}${base.includes("?") ? "&" : "?"}${base.startsWith("/login") ? "callbackUrl" : "next"}=${encodeURIComponent(cb)}` : base;
};

// Student signup, in two steps: their details, then "Keep Everything on
// MentorsMD" and the agreements (components/OnsiteRules.tsx). Both ways to
// sign up (Google, or email and password) need the date of birth and step 2.
// 13-17 year olds also give a parent or guardian, who must consent before
// the account can message or book (#100, #104, #106, #107).
export default function StudentSignupPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  // Read after the page loads, so the server and browser draw the same link.
  const [loginLink, setLoginLink] = useState("/login");
  useEffect(() => setLoginLink(withNext("/login")), []);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [dob, setDob] = useState("");
  const [parent, setParent] = useState(EMPTY_PARENT);
  // Step 2 is "Keep Everything on MentorsMD": how they chose to sign up, or null on step 1.
  const [rules, setRules] = useState<"email" | "google" | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [trap, setTrap] = useState("");
  const recaptcha = useRecaptcha();

  const dobDate = parseDob(dob);
  const age = dobDate ? ageOn(dobDate) : null;
  const tooYoung = age !== null && age < MIN_AGE;
  const minor = age !== null && age >= MIN_AGE && age < ADULT_AGE;
  const basicsOk = !!dobDate && !tooYoung && (!minor || parentComplete(parent));
  const parentFields = minor ? parent : {};

  function missing() {
    if (tooYoung) return UNDER_13_MESSAGE;
    if (!dobDate) return "Add your date of birth first.";
    return "Add your parent or guardian's name, email and phone first.";
  }

  function next(how: "email" | "google") {
    if (!basicsOk) return setError(missing());
    setError("");
    setRules(how);
  }

  async function google() {
    setError("");
    setLoading(true);
    const { ok, data } = await postJson("/api/signup/prepare", { dateOfBirth: dob, agreed: true, rules: true, ...parentFields });
    if (!ok) {
      setError(data.error || "Something went wrong");
      setLoading(false);
      return;
    }
    // New students: the optional "About you" step first (skippable).
    signIn("google", { callbackUrl: withNext("/about-you?welcome=1") });
  }

  async function withEmail() {
    setLoading(true);
    setError("");
    const { ok, data } = await postJson("/api/signup/buyer", {
      name, email, password, timeZone: browserTimeZone(), website: trap, recaptchaToken: await recaptcha("signup"),
      dateOfBirth: dob, agreed: true, rules: true, ...parentFields,
    });
    if (!ok) {
      setError(data.error || "Something went wrong");
      setLoading(false);
      return;
    }
    const login = await signIn("credentials", { email, password, recaptchaToken: (await recaptcha("login")) || "", redirect: false }).catch(() => null);
    if (!login || login.error) {
      // The account was made; only the automatic login didn't go through.
      router.push(withNext("/login?error=SignupLogin"));
      return;
    }
    // The optional "About you" step first (skippable), then Browse.
    // A full page load keeps Google Tag Manager out of account pages.
    if (tagManagerLoaded()) return window.location.assign(withNext("/about-you?welcome=1"));
    router.push(withNext("/about-you?welcome=1"));
    router.refresh();
  }

  if (rules) {
    return (
      <AuthShell paint="blue" title={RULES_COPY.BUYER.sideTitle} body={RULES_COPY.BUYER.side}>
        <RulesStep
          role="BUYER"
          submitLabel={rules === "google" ? "Continue with Google" : "Create Account"}
          busyLabel={rules === "google" ? "Opening Google…" : "Creating Account…"}
          busy={loading}
          error={error}
          onBack={() => { setError(""); setRules(null); }}
          onAccept={rules === "google" ? google : withEmail}
        />
      </AuthShell>
    );
  }

  return (
    <AuthShell paint="blue">
      <div className="stack" style={{ gap: 14 }}>
        <div className="stack-sm">
          <span className="text-muted small">Step 1 of 2</span>
          <h1 className="auth-title">Create Your Account</h1>
          <span className="text-secondary">Free for students. Message any vetted mentor before you book.</span>
        </div>

        {/* Name, email and password first, then date of birth. Google sign-up
            sits below and uses the same date of birth. Both go on to step 2,
            the rules and agreements. */}
        <form onSubmit={(e) => { e.preventDefault(); next("email"); }} className="stack" style={{ gap: 0 }}>
          <Field id="signup-name" label="Full Name">
            <input className="input" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field id="signup-email" label="Email">
            <input className="input" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field id="signup-password" label="Password" help="At least 8 characters.">
            <input className="input" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <Field id="signup-dob" label="Date of Birth" help={<>You need to be at least 13. Students under 18 need a parent or guardian&apos;s consent.</>} error={tooYoung ? UNDER_13_MESSAGE : undefined}>
            <input className="input" type="date" autoComplete="bday" value={dob} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setDob(e.target.value)} />
          </Field>
          {tooYoung && <Alert tone="danger" style={{ marginBottom: 14 }}>{UNDER_13_MESSAGE}</Alert>}
          {minor && <div style={{ marginBottom: 14 }}><ParentFields value={parent} onChange={setParent} /></div>}
          <Honeypot value={trap} onChange={setTrap} />
          {error && <Alert tone="danger" style={{ marginBottom: 14 }}>{error}</Alert>}
          <button className="btn btn-primary btn-lg btn-block" disabled={!name || !email || password.length < 8 || tooYoung}>
            Continue
          </button>
          <RecaptchaNotice />
        </form>
        <div className="or-line">or</div>
        <GoogleButton onClick={() => next("google")} label="Sign up with Google" />
        <span className="text-muted small" style={{ textAlign: "center" }}>Google sign-up uses the date of birth above.</span>
        {minor && (
          <span className="text-muted small">
            After you sign up we email your parent or guardian a link. You can browse mentors right away; messaging and booking open once they consent.
          </span>
        )}
        <span className="text-muted" style={{ textAlign: "center" }}>
          New here? Read our <Link href="/safety" className="link">safety tips</Link>.
        </span>
        <span className="text-secondary" style={{ textAlign: "center" }}>
          Already have an account? <Link href={loginLink} className="link">Log In</Link>
        </span>
        <span className="text-muted" style={{ textAlign: "center" }}>
          Want to mentor? <Link href="/become-a-mentor" className="link">Apply to Mentor</Link>.
        </span>
      </div>
    </AuthShell>
  );
}
