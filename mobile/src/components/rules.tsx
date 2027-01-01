// Agreeing to the documents when signing up, the screen for a document that
// has to be accepted again, and a parent's consent.
import { usePathname } from "expo-router";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { AppState, Pressable, StyleSheet, Text, View } from "react-native";
import { api, errorText, useApi } from "../lib/api";
import { useAuth } from "../lib/auth";
import { RULES_AGREE } from "../lib/rules";
import { openSite } from "../lib/site";
import { fonts, useColors } from "../lib/theme";
import { Btn, Card, Icon, Link, Note, Screen, Small, T, TT } from "./ui";
import { useRefresh } from "./refresh";

// One box to tick. `label`: what a screen reader says.
export function TickBox({ on, onPress, label, children }: { on: boolean; onPress: () => void; label: string; children: ReactNode }) {
  const c = useColors();
  return (
    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={label} onPress={onPress} hitSlop={4} style={{ flexDirection: "row", gap: 12, alignItems: "flex-start", paddingVertical: 10 }}>
      <View style={{ width: 24, height: 24, borderRadius: 6, borderWidth: 1.5, borderColor: on ? c.primary : c.edge, backgroundColor: on ? c.primary : c.surface, alignItems: "center", justifyContent: "center" }}>
        {on ? <Icon name="check" size={15} color={c.onPrimary} /> : null}
      </View>
      <Text style={{ flex: 1, fontFamily: fonts.body, fontSize: 15, lineHeight: 22, color: c.ink }}>{children}</Text>
    </Pressable>
  );
}

function Doc({ label, path }: { label: string; path: string }) {
  const c = useColors();
  return <Text accessibilityRole="link" onPress={() => openSite(path)} style={{ fontFamily: fonts.bodySemi, color: c.link }}>{label}</Text>;
}

// The one tick on student sign-up, the same as the website's
// (components/SignupFields.tsx there), plus Apple's AI disclosure.
export function AgreeTick({ on, onPress }: { on: boolean; onPress: () => void }) {
  return (
    <View>
      <TickBox on={on} onPress={onPress} label={`I agree to the Terms of Service, Privacy Policy and Community Guidelines, and to messages being checked for safety, including by Anthropic’s AI. ${RULES_AGREE.BUYER}`}>
        I agree to the <Doc label="Terms of Service" path="/terms" />, <Doc label="Privacy Policy" path="/privacy" /> and <Doc label="Community Guidelines" path="/community-guidelines" />, and to my messages being checked for safety, including by an outside AI service (Anthropic). {RULES_AGREE.BUYER}
      </TickBox>
      {/* Links inside a ticked line can't be reached by a screen reader, so they're also here. */}
      <Link label="Read the Terms" onPress={() => openSite("/terms")} />
    </View>
  );
}

// Over the whole app until someone adds their date of birth or accepts an
// updated document (/api/me/gate, as on the website). Not over a call. One
// copy, in the root layout.
const CHECK_AGAIN_MS = 60_000;
type Gate = { needsDob?: boolean; legal?: { label: string }[] };
export function TermsGate() {
  const { user, signOut } = useAuth();
  const path = usePathname();
  const id = user?.id;
  const [need, setNeed] = useState<{ id: string; form: string } | null>(null);
  const last = useRef(0);

  const check = useCallback(async () => {
    if (!id) return;
    last.current = Date.now();
    try {
      const d = await api<{ gate?: Gate | null }>("/api/me/gate");
      const g = d.gate;
      const form = g?.needsDob ? "Please add your date of birth and agree to our terms. It takes a minute." : g?.legal?.length ? `Please read and accept the updated ${g.legal.map((x) => x.label).join(", ")}.` : null;
      setNeed(form ? { id, form } : null);
    } catch {
      // No connection: asked again when the app is next opened.
      last.current = 0;
    }
  }, [id]);
  useEffect(() => { void check(); }, [check]);
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => { if (s === "active" && Date.now() - last.current > CHECK_AGAIN_MS) void check(); });
    return () => sub.remove();
  }, [check]);

  // Back from the website's form: look again.
  const at = useRef(path);
  useEffect(() => {
    if (at.current === "/site" && path !== "/site") void check();
    at.current = path;
  }, [path, check]);

  if (!user || need?.id !== user.id || path.startsWith("/call") || path === "/site") return null;
  // The website has the form for these (components/AccountGate.tsx).
  return (
    <View style={StyleSheet.absoluteFill} accessibilityViewIsModal>
      <Screen footer={<><Btn kind="dark" label="Continue" onPress={() => openSite("/dashboard")} /><Btn kind="line" label="Log Out" onPress={() => void signOut()} /></>}>
        <T>One More Step</T>
        <Note ink>{need.form}</Note>
        <Note>It opens here in the app. Tap Done at the top when you’ve finished.</Note>
      </Screen>
    </View>
  );
}

// A student under 18 whose parent or guardian hasn't consented yet: who we
// emailed, and sending it again. On their Home, as on the website.
type Minor = { status: string; parentName: string | null; parentEmail: string | null; requestStatus: string | null };
export function ParentCard() {
  const q = useApi<{ gate?: { minor?: Minor | null } | null }>("/api/me/gate");
  useRefresh(q.reload);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const m = q.data?.gate?.minor;
  if (!m || m.status === "CONSENTED") return null;
  const declined = m.status === "WITHDRAWN", expired = m.requestStatus === "EXPIRED";
  const resend = async () => {
    setBusy(true);
    try {
      const r = await api<{ emailSent?: boolean }>("/api/me/gate", { body: { action: "resend" } });
      setNote(r.emailSent === false ? "The email didn’t send. Please try again in a few minutes." : "Sent. Ask them to check their inbox and spam folder.");
      q.reload();
    } catch (e) {
      setNote(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card tone="warn">
      <TT>{declined ? "Your Parent or Guardian Didn’t Consent" : expired ? "The Consent Link Ran Out" : "Waiting for Your Parent or Guardian"}</TT>
      <Note ink>{declined ? "You can look at mentors, but you can’t message or book until they consent." : `${expired ? "The link we emailed" : "We emailed"} ${m.parentName || "them"}${m.parentEmail ? ` (${m.parentEmail})` : ""}${expired ? " no longer works. Send a new one." : " a link."} Messages and booking open once they consent.`}</Note>
      {note ? <Small>{note}</Small> : null}
      <Btn kind="line" sm label={busy ? "Sending…" : declined ? "Ask Again" : expired ? "Send a New Link" : "Send the Email Again"} disabled={busy} onPress={resend} />
      {declined ? null : <Link label="Change Parent or Guardian" onPress={() => openSite("/dashboard")} />}
    </Card>
  );
}
