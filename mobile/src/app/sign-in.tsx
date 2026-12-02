import * as WebBrowser from "expo-web-browser";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Hero } from "../components/paint";
import { Btn, Card, Field, Link, Note, Screen, Small } from "../components/ui";
import { SITE, errorText } from "../lib/api";
import { areaFor, useAuth } from "../lib/auth";
import { useColors } from "../lib/theme";

// Log in with a MentorsMD account (the same email and password as the
// website). Students can sign up in the app; mentors apply on the website.
export default function SignIn() {
  const c = useColors();
  const router = useRouter();
  const { user, signIn } = useAuth();
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Signed in: back to the first screen, which opens their own area.
  const area = user ? areaFor(user.role) : null;
  useFocusEffect(useCallback(() => {
    if (area) router.dismissTo("/");
  }, [area, router]));

  const go = async () => {
    setError(null);
    if (!email.trim() || !pw) return setError("Enter your email and password.");
    setBusy(true);
    try {
      const r = await signIn(email, pw);
      if (r.status === "needs-code") {
        router.push({ pathname: "/two-step", params: { challenge: r.challenge, method: r.method, email: r.email } });
      } else if (!areaFor(r.user.role)) {
        setError("Team accounts use the MentorsMD website. Students and mentors can sign in here.");
      }
      setPw("");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen edges={["bottom"]} hero={<Hero kind="plum" back size={48} title="Welcome Back" sub="Pick up where you left off: messages, orders and calls are all in one place." />}>
      {user && !area ? (
        <Card tone="warn"><Note style={{ color: c.warnFg }}>Team accounts use the MentorsMD website. Students and mentors can sign in here.</Note></Card>
      ) : null}
      <Field label="Email" value={email} onChange={setEmail} placeholder="you@example.com" />
      <Field label="Password" value={pw} onChange={setPw} secure />
      {error ? <Small style={{ color: c.danger }}>{error}</Small> : null}
      <Btn kind="dark" label={busy ? "Logging In…" : "Log In"} disabled={busy} onPress={go} />
      <Link style={{ alignSelf: "center" }} label="Forgot Password?" onPress={() => WebBrowser.openBrowserAsync(SITE + "/forgot-password")} />
      <Link style={{ alignSelf: "center" }} label="New Here? Create a Free Account" onPress={() => router.replace("/sign-up")} />
      <Link style={{ alignSelf: "center" }} label="Browse Mentors Without Signing In" onPress={() => router.push("/browse")} />
      <Small style={{ textAlign: "center" }}>Signed up with Google? Use Forgot Password to set a password for the app. Mentors apply on mentorsmd.com, then sign in here.</Small>
    </Screen>
  );
}
