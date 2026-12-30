"use client";

import { tagManagerLoaded } from "@/components/GoogleTagManager";
import { useState } from "react";
import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { postJson } from "@/lib/postJson";
import { browserTimeZone } from "@/lib/tz";
import { useRecaptcha, RecaptchaNotice } from "@/components/FormGuards";
import { ADULT_AGE, MIN_AGE, UNDER_13_MESSAGE, ageOn, parseDob } from "@/lib/legalKinds";
import { Alert, Field } from "@/components/ui";
import { ParentFields, parentComplete } from "@/components/SignupFields";
import { RulesStep } from "@/components/OnsiteRules";

// The same questions as signup (date of birth, agreement, and for 13-17 a
// parent or guardian), plus a password. The parent who bought the gift is
// filled in as the parent or guardian; the student can change it.
export function ClaimForm({ token, email, name: startName, parentName, parentEmail }: { token: string; email: string; name: string; parentName: string; parentEmail: string }) {
  const router = useRouter();
  const recaptcha = useRecaptcha();
  const [name, setName] = useState(startName);
  const [password, setPassword] = useState("");
  const [dob, setDob] = useState("");
  const [parent, setParent] = useState({ parentName, parentEmail, parentPhone: "" });
  const [step, setStep] = useState(1); // 2: "Keep Everything on MentorsMD" and the agreements
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const dobDate = parseDob(dob);
  const age = dobDate ? ageOn(dobDate) : null;
  const tooYoung = age !== null && age < MIN_AGE;
  const minor = age !== null && age >= MIN_AGE && age < ADULT_AGE;

  function next(e: React.FormEvent) {
    e.preventDefault();
    if (!dobDate) return setError("Add your date of birth.");
    if (minor && !parentComplete(parent)) return setError("Add your parent or guardian's name, email and phone.");
    setError("");
    setStep(2);
  }

  async function submit() {
    setLoading(true);
    setError("");
    const { ok, data: d } = await postJson("/api/gift/claim", { token, name, password, dateOfBirth: dob, agreed: true, rules: true, timeZone: browserTimeZone(), ...(minor ? parent : {}) });
    if (!ok) {
      setError(d.error || "Something went wrong");
      setLoading(false);
      return;
    }
    const login = await signIn("credentials", { email, password, recaptchaToken: (await recaptcha("login")) || "", redirect: false }).catch(() => null);
    if (!login || login.error) {
      router.push("/login");
      return;
    }
    // A full page load leaves Tag Manager behind (components/GoogleTagManager.tsx).
    const to = d.orderId ? `/orders/${d.orderId}` : "/credit";
    if (tagManagerLoaded()) return window.location.assign(to);
    router.push(to);
    router.refresh();
  }

  if (step === 2) {
    return <RulesStep role="BUYER" submitLabel="Set Up My Account" busyLabel="Setting Up…" busy={loading} error={error} onBack={() => { setError(""); setStep(1); }} onAccept={submit} />;
  }

  return (
    <form onSubmit={next} className="stack" style={{ gap: 0 }}>
      <div className="stack-sm" style={{ marginBottom: 18 }}>
        <span className="text-muted small">Step 1 of 2</span>
        <h1 className="auth-title">Set Up Your Account</h1>
        <span className="text-secondary">You&apos;ll log in with <b>{email}</b>.</span>
      </div>
      <Field id="claim-name" label="Full Name">
        <input className="input" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} required />
      </Field>
      <Field id="claim-password" label="Choose a Password" help="At least 8 characters.">
        <input className="input" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
      </Field>
      <Field id="claim-dob" label="Date of Birth" help={<>You need to be at least 13. Students under 18 need a parent or guardian&apos;s consent.</>} error={tooYoung ? UNDER_13_MESSAGE : undefined}>
        <input className="input" type="date" autoComplete="bday" value={dob} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setDob(e.target.value)} required />
      </Field>
      {tooYoung && <Alert tone="danger" style={{ marginBottom: 14 }}>{UNDER_13_MESSAGE}</Alert>}
      {minor && <div style={{ marginBottom: 14 }}><ParentFields value={parent} onChange={setParent} /></div>}
      {error && <Alert tone="danger" style={{ marginBottom: 14 }}>{error}</Alert>}
      <button className="btn btn-primary btn-lg btn-block" disabled={!name || password.length < 8 || tooYoung}>
        Continue
      </button>
      {minor && <span className="text-muted small" style={{ marginTop: 14 }}>We&apos;ll email your parent or guardian a short consent form. You can browse right away; messaging, booking and using your gift open once they consent.</span>}
      <span className="text-muted small" style={{ textAlign: "center", marginTop: 14 }}>
        Already set up? <Link href="/login" className="link">Log In</Link>
      </span>
      <RecaptchaNotice />
    </form>
  );
}
