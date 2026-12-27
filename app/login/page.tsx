"use client";

import { Suspense, useState } from "react";
import { signIn } from "next-auth/react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { AuthShell, GoogleButton } from "@/components/AuthShell";
import { Alert, Field } from "@/components/ui";
import { Honeypot, useRecaptcha, RecaptchaNotice } from "@/components/FormGuards";
import { CANT_CONNECT } from "@/lib/postJson";
import { homeForRole, isPending2faRole, verifyPathFor } from "@/lib/sessionRules";
import { markWelcome, startWelcome } from "@/components/SignInWelcome";
import { tagManagerLoaded } from "@/components/GoogleTagManager";

// Only allow redirects back into this site.
function safeCallback() {
  const cb = new URLSearchParams(window.location.search).get("callbackUrl") || "";
  return cb.startsWith("/") && !cb.startsWith("//") ? cb : "";
}

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}

// NextAuth sends sign-in problems back here as ?error=... (lib/auth.ts).
// A wrong email/password is shown by the form itself, not here.
function authErrorText(code: string) {
  if (!code || code === "CredentialsSignin") return "";
  if (code === "OAuthAccountNotLinked")
    return "This email already has a MentorsMD account. Log in with your email and password below. No password yet (for example, an account a parent set up with a gift)? Use the \"Set up your account\" email, or Forgot password.";
  if (code === "AccessDenied")
    return "Google sign-in isn't available for this account. Mentors log in with their email and password. If you think this is a mistake, contact us.";
  if (code === "SignupLogin") return "Your account is ready. Log in to continue.";
  return "That sign-in didn't work. Please try again, or log in with your email and password.";
}

function LoginForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [trap, setTrap] = useState("");
  const recaptcha = useRecaptcha();
  // ?reason=idle when a login ran out, ?reason=ended when it was ended
  // elsewhere (e.g. a password change on another device).
  const params = useSearchParams();
  const reason = params?.get("reason") || "";
  const authError = authErrorText(params?.get("error") || "");
  // "Create a free account" keeps where they were going (e.g. a mentor's
  // profile), so they land back there after signing up.
  const cbParam = params?.get("callbackUrl") || "";
  const signupHref = cbParam.startsWith("/") && !cbParam.startsWith("//") ? `/signup?callbackUrl=${encodeURIComponent(cbParam)}` : "/signup";

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");
    const res = await signIn("credentials", { email, password, website: trap, recaptchaToken: (await recaptcha("login")) || "", redirect: false }).catch(() => null);
    if (!res) {
      setLoading(false);
      return setError(CANT_CONNECT);
    }
    if (res.error) {
      setLoading(false);
      setError("That email or password isn't right. After several failed attempts, logging in is paused for 15 minutes. Resetting your password unlocks your account right away.");
      return;
    }
    // Send each role to its home.
    const session = await fetch("/api/auth/session").then((r) => r.json()).catch(() => ({}));
    const role = session?.user?.role;
    const cb = safeCallback();
    // Admins, mentors (and students who turned it on) enter their 2-step
    // code first, unless this browser is trusted (lib/mfa.ts).
    // The "You're in" welcome (moment 19): after the 2-step code when there is one, otherwise now.
    if (isPending2faRole(role)) {
      markWelcome();
      const realRole = String(role).replace("_2FA", "");
      const next = cb || homeForRole(realRole);
      const verify = `${verifyPathFor(role)}?next=${encodeURIComponent(next)}`;
      // A full page load keeps Google Tag Manager out of account pages.
      if (tagManagerLoaded()) return window.location.assign(verify);
      router.push(verify);
      router.refresh();
      return;
    }
    if (tagManagerLoaded()) {
      markWelcome(); // plays on the page they land on
      return window.location.assign(cb || homeForRole(role));
    }
    startWelcome(session?.user?.name || "");
    router.push(cb || homeForRole(role));
    router.refresh();
  }

  return (
    <AuthShell title="Welcome Back" body="Pick up where you left off: messages, orders and calls are all in one place.">
      <div className="stack" style={{ gap: 14 }}>
        <h1 className="auth-title">Log In</h1>
        {reason === "idle" && <Alert tone="warning">You were logged out due to inactivity. Log in to pick up where you left off.</Alert>}
        {authError && <Alert tone="warning">{authError}</Alert>}
        {reason === "ended" && <Alert tone="warning">Your session ended. Please log in again.</Alert>}
        <GoogleButton onClick={() => { markWelcome(); signIn("google", { callbackUrl: safeCallback() || "/dashboard" }); }} />
        <span className="text-muted">Google sign-in is for student accounts. Mentors log in with email, unless they also have a student account linked to Google.</span>
        <div className="or-line">or</div>
        <form onSubmit={handleSubmit} className="stack" style={{ gap: 0 }}>
          <Field id="login-email" label="Email">
            <input className="input" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field id="login-password" label={<span className="between">Password<Link href="/forgot-password" className="link small">Forgot Password?</Link></span>}>
            <input className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <Honeypot value={trap} onChange={setTrap} />
          {error && <Alert tone="danger" style={{ marginBottom: 14 }}>{error}</Alert>}
          <button className="btn btn-primary btn-lg btn-block" disabled={loading || !email || !password}>
            {loading ? "Logging In…" : "Log In"}
          </button>
          <RecaptchaNotice />
        </form>
        <span className="text-secondary" style={{ textAlign: "center" }}>
          New here? <Link href={signupHref} className="link">Create a Free Account</Link>
        </span>
      </div>
    </AuthShell>
  );
}
