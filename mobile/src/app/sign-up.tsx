import * as WebBrowser from "expo-web-browser";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { Hero } from "../components/paint";
import { Btn, Card, Field, Icon, Link, Note, Screen, Small, TT } from "../components/ui";
import { ApiError, SITE, errorText } from "../lib/api";
import { areaFor, useAuth } from "../lib/auth";
import { localZone } from "../lib/format";
import { useOverlay } from "../lib/overlay";
import { ADULT_AGE, MIN_AGE, UNDER_13_MESSAGE, ageOn, dobDigits, dobToIso, parentComplete, parseDob } from "../lib/signup";
import { fonts, useColors } from "../lib/theme";

// Student sign-up, the same form as the website's (app/signup/page.tsx):
// date of birth (13 or older), a parent or guardian for 13-17, and the
// agreement. The website checks everything again (/api/app/auth/signup).
// Google sign-up and mentor applications open the website.
const open = (path: string) => WebBrowser.openBrowserAsync(SITE + path);

export default function SignUp() {
  const c = useColors();
  const router = useRouter();
  const { toast } = useOverlay();
  const { user, signUp, signIn } = useAuth();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [dobText, setDobText] = useState("");
  const [parent, setParent] = useState({ parentName: "", parentEmail: "", parentPhone: "" });
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [useSite, setUseSite] = useState(false);

  const area = user ? areaFor(user.role) : null;
  useFocusEffect(useCallback(() => {
    if (area) router.dismissTo("/");
  }, [area, router]));

  const iso = dobToIso(dobText);
  const dob = parseDob(iso);
  const age = dob ? ageOn(dob) : null;
  const tooYoung = age !== null && age < MIN_AGE;
  const minor = age !== null && age >= MIN_AGE && age < ADULT_AGE;
  const set = (k: keyof typeof parent) => (v: string) => setParent((p) => ({ ...p, [k]: v }));

  const missing = () => {
    if (!name.trim()) return "Enter your name.";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return "Enter a valid email address.";
    if (pw.length < 8) return "Password must be at least 8 characters.";
    if (!dob) return "Enter your date of birth as MM/DD/YYYY.";
    if (tooYoung) return UNDER_13_MESSAGE;
    if (minor && !parentComplete(parent)) return "Add your parent or guardian’s name, email and phone.";
    if (!agreed) return "Tick the box to agree to the Terms, Privacy Policy and Community Guidelines.";
    return null;
  };

  const go = async () => {
    const m = missing();
    setError(m);
    if (m || busy) return;
    setBusy(true);
    try {
      await signUp({ name: name.trim(), email: email.trim(), password: pw, dateOfBirth: iso, agreed, timeZone: localZone() || undefined, ...(minor ? parent : {}) });
    } catch (e) {
      setError(errorText(e));
      // This phone or this website can't sign up in the app: offer the website.
      const code = e instanceof ApiError ? String(e.data?.code || "") : "";
      setUseSite(code.startsWith("ATTEST_") || code === "USE_WEBSITE" || (e instanceof ApiError && e.status === 404));
      setBusy(false);
      return;
    }
    // The account exists; sign in with it.
    try {
      const r = await signIn(email, pw);
      toast(minor ? "Account created. We emailed you and your parent or guardian." : "Account created. Check your email to confirm it.");
      if (r.status === "needs-code") router.replace({ pathname: "/two-step", params: { challenge: r.challenge, method: r.method, email: r.email } });
    } catch {
      toast("Account created. Log in to continue.");
      router.replace("/sign-in");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen edges={["bottom"]} hero={<Hero kind="blue" back size={48} title="Create Your Account" sub="Free for students. Message any vetted mentor before you book." />}>
      <Btn kind="line" label="Sign Up with Google on mentorsmd.com" onPress={() => open("/signup")} />
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <View style={{ flex: 1, height: 1, backgroundColor: c.rule }} />
        <Small>or</Small>
        <View style={{ flex: 1, height: 1, backgroundColor: c.rule }} />
      </View>

      <Field kind="name" label="Full Name" value={name} onChange={setName} />
      <Field kind="newEmail" label="Email" value={email} onChange={setEmail} placeholder="you@example.com" />
      <Field kind="newPassword" secure label="Password" value={pw} onChange={setPw} placeholder="At least 8 characters" />
      <View style={{ gap: 8 }}>
        <Field kind="birthday" label="Date of Birth" value={dobText} onChange={(v) => setDobText(dobDigits(v))} placeholder="MM/DD/YYYY" />
        {tooYoung ? <Small style={{ color: c.danger }}>{UNDER_13_MESSAGE}</Small> : <Small>You need to be at least 13. Students under 18 need a parent or guardian’s consent.</Small>}
      </View>

      {minor ? (
        <View style={{ gap: 16, borderTopWidth: 1, borderBottomWidth: 1, borderColor: c.rule, paddingVertical: 18 }}>
          <View style={{ gap: 6 }}>
            <TT>Your Parent or Guardian</TT>
            <Note>Because you’re under 18, we’ll email them a link to read our Terms and the Parental Consent form and give consent. They also get a receipt for every order.</Note>
            <Link label="Read the Parental Consent Form" onPress={() => open("/parental-consent")} />
          </View>
          <Field kind="otherName" label="Their Full Name" value={parent.parentName} onChange={set("parentName")} />
          <Field kind="otherEmail" label="Their Email" value={parent.parentEmail} onChange={set("parentEmail")} />
          <Field kind="otherPhone" label="Their Phone" value={parent.parentPhone} onChange={set("parentPhone")} />
          <Small>You can browse mentors right away. Messaging and booking open once they consent.</Small>
        </View>
      ) : null}

      <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: agreed }} accessibilityLabel="I agree to the Terms of Service, Privacy Policy and Community Guidelines" onPress={() => setAgreed((a) => !a)} hitSlop={6}
        style={{ flexDirection: "row", gap: 12, alignItems: "flex-start" }}>
        <View style={{ width: 24, height: 24, borderRadius: 6, borderWidth: 1.5, borderColor: agreed ? c.primary : c.edge, backgroundColor: agreed ? c.primary : c.surface, alignItems: "center", justifyContent: "center" }}>
          {agreed ? <Icon name="check" size={15} color={c.onPrimary} /> : null}
        </View>
        <Text style={{ flex: 1, fontFamily: fonts.body, fontSize: 14.5, lineHeight: 21, color: c.muted }}>
          I agree to the <Doc label="Terms of Service" path="/terms" />, <Doc label="Privacy Policy" path="/privacy" /> and <Doc label="Community Guidelines" path="/community-guidelines" />.
        </Text>
      </Pressable>

      {error ? <Small style={{ color: c.danger }}>{error}</Small> : null}
      {useSite ? <Card tone="warn"><Note ink>You can create your account on the website, then log in here.</Note><Btn sm kind="line" label="Sign Up on mentorsmd.com" onPress={() => open("/signup")} /></Card> : null}
      <Btn kind="dark" label={busy ? "Creating Account…" : "Create Account"} disabled={busy || tooYoung} onPress={go} />

      <Link style={{ alignSelf: "center" }} label="Already Have an Account? Log In" onPress={() => router.replace("/sign-in")} />
      <Link style={{ alignSelf: "center" }} label="New Here? Read Our Safety Tips" onPress={() => open("/safety")} />
      <Link style={{ alignSelf: "center" }} label="Want to Mentor? Apply on mentorsmd.com" onPress={() => open("/become-a-mentor")} />
    </Screen>
  );
}

function Doc({ label, path }: { label: string; path: string }) {
  const c = useColors();
  return <Text accessibilityRole="link" onPress={() => open(path)} style={{ fontFamily: fonts.bodySemi, color: c.link }}>{label}</Text>;
}
