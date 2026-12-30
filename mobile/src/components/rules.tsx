// "Keep Everything on MentorsMD" on the phone (wording in lib/rules.ts, the
// same as the website's components/OnsiteRules.tsx): step 2 of signing up,
// the screen for people who joined before the rules, the line at the top of
// a conversation, and the tick before paying.
import { usePathname } from "expo-router";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { AppState, BackHandler, Pressable, StyleSheet, Text, View } from "react-native";
import { api, errorText, useApi } from "../lib/api";
import { useAuth } from "../lib/auth";
import { RULES_CHANGED, RULES_CONTACT, RULES_COPY, RULES_ROWS, RULES_SHORT_WHY, RULES_TITLE, boldParts, rulesRole, type RulesRole } from "../lib/rules";
import { openSite } from "../lib/site";
import { fonts, useColors } from "../lib/theme";
import { Btn, Card, H, Icon, Link, Note, Screen, Small, T, TT, type IconName } from "./ui";
import { useRefresh } from "./refresh";

const ROW_ICON: Record<(typeof RULES_ROWS)[number]["key"], IconName> = { calls: "video", messages: "message-square", writing: "edit-2", planning: "calendar", payment: "credit-card" };

export function RulesPenalty({ role }: { role: RulesRole }) {
  const c = useColors();
  const copy = RULES_COPY[role];
  return (
    <Card tone="danger">
      <Text style={{ fontFamily: fonts.bodyBold, fontSize: 17, lineHeight: 22, color: c.danger }}>{copy.penaltyTitle}</Text>
      {copy.penalty.map((p) => (
        <View key={p.text} style={{ gap: 2 }}>
          {p.title ? <Text style={{ fontFamily: fonts.bodySemi, fontSize: 15, color: c.ink }}>{p.title}</Text> : null}
          <Note ink>{p.text}</Note>
        </View>
      ))}
    </Card>
  );
}

function RulesContact() {
  const c = useColors();
  return (
    <View style={{ flexDirection: "row", gap: 14, alignItems: "flex-start" }}>
      <Icon name="slash" size={21} color={c.danger} />
      <Text style={{ flex: 1, fontFamily: fonts.body, fontSize: 15, lineHeight: 22, color: c.ink }}>
        <Text style={{ fontFamily: fonts.bodySemi }}>{RULES_CONTACT.title}</Text> {RULES_CONTACT.text}
      </Text>
    </View>
  );
}

function RulesRows() {
  const c = useColors();
  return (
    <View style={{ borderBottomWidth: 1, borderColor: c.rule }}>
      {RULES_ROWS.map((r) => (
        <View key={r.key} style={{ flexDirection: "row", gap: 14, alignItems: "flex-start", paddingVertical: 11, borderTopWidth: 1, borderColor: c.rule }}>
          <Icon name={ROW_ICON[r.key]} size={21} color={c.primary} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ fontFamily: fonts.body, fontSize: 15, lineHeight: 21, color: c.ink }}><Text style={{ fontFamily: fonts.bodySemi }}>{r.label}:</Text> {r.use}</Text>
            <Small>{r.not}</Small>
          </View>
        </View>
      ))}
    </View>
  );
}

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

const NO_TICKS: boolean[] = [false, false, false, false];
function Doc({ label, path }: { label: string; path: string }) {
  const c = useColors();
  return <Text accessibilityRole="link" onPress={() => openSite(path)} style={{ fontFamily: fonts.bodySemi, color: c.link }}>{label}</Text>;
}

function RulesTicks({ role, value, onChange, aiCheck }: { role: RulesRole; value: boolean[]; onChange: (f: (v: boolean[]) => boolean[]) => void; aiCheck?: boolean }) {
  const flip = (i: number) => () => onChange((all) => all.map((v, j) => (j === i ? !v : v)));
  const mentor = role === "SELLER";
  return (
    <View>
      {RULES_COPY[role].ticks.map((t, i) => (
        <TickBox key={t} on={value[i]} onPress={flip(i)} label={t.replace(/\*\*/g, "")}>
          {boldParts(t).map((p, j) => (p.bold ? <Text key={j} style={{ fontFamily: fonts.bodyBold }}>{p.text}</Text> : p.text))}
        </TickBox>
      ))}
      <TickBox on={value[3]} onPress={flip(3)} label={`I agree to the ${mentor ? "Mentor Agreement, " : ""}Terms of Service, Privacy Policy and Community Guidelines${aiCheck ? ", and to messages being checked for safety, including by Anthropic’s AI" : ""}`}>
        I agree to the {mentor ? <><Doc label="Mentor Agreement" path="/mentor-agreement" />, </> : null}<Doc label="Terms of Service" path="/terms" />, <Doc label="Privacy Policy" path="/privacy" /> and <Doc label="Community Guidelines" path="/community-guidelines" />{aiCheck ? ", and to my messages being checked for safety, including by an outside AI service (Anthropic)" : ""}.
      </TickBox>
      {/* Links inside a ticked line can't be reached by a screen reader, so they're also here. */}
      <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 16, rowGap: 8, paddingTop: 4 }}>
        {mentor ? <Link label="Read the Mentor Agreement" onPress={() => openSite("/mentor-agreement")} /> : null}
        <Link label="Read the Terms" onPress={() => openSite("/terms")} />
      </View>
    </View>
  );
}

// The whole screen: signing up (onBack) or an account from before the rules (onLogOut).
export function RulesScreen({ role, changed, submitLabel, busyLabel, busy, error, extra, aiCheck, onAccept, onBack, onLogOut }: {
  role: RulesRole; changed?: boolean; submitLabel: string; busyLabel: string; busy: boolean; error: string | null; extra?: ReactNode; aiCheck?: boolean;
  onAccept: () => void; onBack?: () => void; onLogOut?: () => void;
}) {
  const c = useColors();
  const [ticks, setTicks] = useState(NO_TICKS);
  const left = ticks.filter((t) => !t).length;
  // Android's back button: to the form, or nowhere (it can't be skipped).
  const back = useRef(onBack);
  back.current = busy ? undefined : onBack;
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => { back.current?.(); return true; });
    return () => sub.remove();
  }, []);
  return (
    <Screen
      footer={
        <>
          {error ? <Small style={{ color: c.danger }}>{error}</Small> : null}
          {extra}
          <Btn kind="dark" label={busy ? busyLabel : submitLabel} disabled={busy || left > 0} onPress={onAccept} />
          {/* Kept in place when done, so the button doesn’t jump. */}
          <Small style={{ textAlign: "center" }}>{left ? `Tick every box to continue. ${left} left.` : " "}</Small>
        </>
      }>
      {onBack || onLogOut ? (
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
          {onBack ? <Link label="Back" onPress={busy ? undefined : onBack} /> : <View />}
          {onBack ? <Small>Step 2 of 2</Small> : <Link label="Log Out" onPress={busy ? undefined : onLogOut} />}
        </View>
      ) : null}
      <View style={{ gap: 8 }}>
        {changed ? <H>{RULES_CHANGED.title}</H> : <T>{RULES_TITLE}</T>}
        <Note>{changed ? RULES_CHANGED.text : RULES_SHORT_WHY}</Note>
      </View>
      <RulesPenalty role={role} />
      <RulesRows />
      <RulesContact />
      <RulesTicks role={role} value={ticks} onChange={setTicks} aiCheck={aiCheck} />
    </Screen>
  );
}

// Over the whole app until someone who joined before the rules accepts them
// (/api/me/gate, as on the website). Not over a call. One copy, in the root
// layout. A website that doesn't know about the rules yet never asks.
const CHECK_AGAIN_MS = 60_000;
type Gate = { rules?: "new" | "changed" | null; needsDob?: boolean; legal?: { label: string }[] };
export function RulesGate() {
  const { user, signOut } = useAuth();
  const path = usePathname();
  const id = user?.id;
  const [need, setNeed] = useState<{ id: string; rules: "new" | "changed" | null; form: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const last = useRef(0);

  const check = useCallback(async () => {
    if (!id) return;
    last.current = Date.now();
    try {
      const d = await api<{ gate?: Gate | null }>("/api/me/gate");
      const g = d.gate;
      const form = g?.needsDob ? "Please add your date of birth and agree to our terms. It takes a minute." : g?.legal?.length ? `Please read and accept the updated ${g.legal.map((x) => x.label).join(", ")}.` : null;
      setNeed(g && (g.rules || form) ? { id, rules: g.rules || null, form: g.rules && !g.needsDob ? null : form } : null);
    } catch {
      // No connection: asked again when the app is next opened.
      last.current = 0;
    }
  }, [id]);
  useEffect(() => { setError(null); void check(); }, [check]);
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
  if (need.form)
    return (
      <View style={StyleSheet.absoluteFill} accessibilityViewIsModal>
        <Screen footer={<><Btn kind="dark" label="Continue" onPress={() => openSite("/dashboard")} /><Btn kind="line" label="Log Out" onPress={() => void signOut()} /></>}>
          <T>One More Step</T>
          <Note ink>{need.form}</Note>
          <Note>It opens here in the app. Tap Done at the top when you’ve finished.</Note>
        </Screen>
      </View>
    );

  const accept = async () => {
    setBusy(true);
    setError(null);
    try {
      await api("/api/me/gate", { body: { action: "rules", agreed: true } });
      setNeed(null);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={StyleSheet.absoluteFill} accessibilityViewIsModal>
      <RulesScreen key={user.id} role={rulesRole(user.role)} changed={need.rules === "changed"} submitLabel="Accept and Continue" busyLabel="Saving…" busy={busy} error={error} onAccept={accept} onLogOut={() => void signOut()} />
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

// The line at the top of every conversation.
export function RulesBanner({ role }: { role: RulesRole }) {
  const c = useColors();
  return (
    <View style={{ backgroundColor: c.tintSoft, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 10 }}>
      <Text style={{ fontFamily: fonts.body, fontSize: 13.5, lineHeight: 19, color: c.ink }}><Text style={{ fontFamily: fonts.bodySemi }}>Keep everything on MentorsMD.</Text> {RULES_COPY[role].banner}</Text>
    </View>
  );
}
