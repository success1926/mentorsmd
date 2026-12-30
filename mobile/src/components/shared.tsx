import { useFocusEffect, useRouter } from "expo-router";
import { AppState, Pressable, ScrollView, Text, View } from "react-native";
import { initPaymentSheet, initStripe, presentPaymentSheet } from "@stripe/stripe-react-native";
import { useOverlay } from "../lib/overlay";
import { fonts, useColors } from "../lib/theme";
import { Av, Bar, Btn, Card, DateBox, Eyebrow, Field, Grow, H, Hdr, Link, LoadError, Loading, Note, Price, Row, RowV, Sec, Small, SS, StatusBadge, TT } from "./ui";
import { useCallback, useRef, useState } from "react";
import Constants from "expo-constants";
import * as WebBrowser from "expo-web-browser";
import { api, dollars, errorText, SITE, useApi } from "../lib/api";
import { useAuth } from "../lib/auth";
import { PlanPicker, planProblem, type Plan } from "./plan";
import { checkoutTick } from "../lib/rules";
import { RulesPenalty, TickBox } from "./rules";
import { useBlocked, useRefresh } from "./refresh";
import { useConfirm, WarningsCard, warningsOf, type Warning } from "./mentorSheets";
import { callMinutes, canChangeOnline, dayNum, dow, hoursSummary, JOIN_OPENS_MINUTES_BEFORE, joinState, pkgTitle, shortHours, splitCredit, type Pkg } from "../lib/orders";
import { fmtDateTime, fmtDay, fmtTime, initialsOf } from "../lib/format";
export { useRefresh } from "./refresh";

// One of the student's packages (from /api/packages), with hours left.
export function PkgCard({ p }: { p: Pkg }) {
  const router = useRouter();
  const h = hoursSummary(p);
  return (
    <Card onPress={() => router.push(`/student/package/${p.id}`)}>
      <RowV>
        <Av init={initialsOf(p.seller?.name || "")} photo={p.seller?.photoUrl} size={36} />
        <Grow><TT numberOfLines={2}>{pkgTitle(p)}</TT><SS>{p.seller?.name}</SS></Grow>
        <View style={{ flexShrink: 1, maxWidth: "42%" }}><StatusBadge order={p} audience="student" /></View>
      </RowV>
      <Bar pct={h.purchased ? ((h.purchased - h.left) / h.purchased) * 100 : 0} />
      <SS>
        {shortHours(h.left)} left of {shortHours(h.purchased)} · {h.callsHeld} {h.callsHeld === 1 ? "call" : "calls"} held
        {p.newMessages ? ` · ${p.newMessages} new message${p.newMessages === 1 ? "" : "s"}` : ""}
      </SS>
    </Card>
  );
}

// ---------- paying ----------
// What can be bought in the app (/api/app/checkout on the website).
export type CheckoutWhat =
  | { type: "offer"; gigId: string; plan?: Plan }
  | { type: "call"; mentorId: string; start: string; minutes: 30 | 60 }
  | { type: "hours"; orderId: string; hours: number; plan?: Plan };
// rules: they ticked to keep all work on MentorsMD (lib/rules.ts).
type CheckoutStart = {
  paid: boolean; orderId: string; topUpId?: string;
  clientSecret?: string; paymentIntentId?: string; chargeCents?: number; creditCents?: number; publishableKey?: string | null;
};
// "checking": the sheet closed but we couldn't confirm the payment was
// cancelled (no connection, or Stripe is still processing it), so it may
// still go through.
export type CheckoutResult = { status: "paid" | "pending" | "cancelled" | "checking"; orderId: string };
export const CHECKING_MESSAGE = "We’re checking your payment. If it went through, your package will appear in a minute.";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Only called from the pay sheet, whose button waits for the rules tick.
// Pays through Stripe's payment sheet (card, Apple Pay, Google Pay), after
// MentorsMD credit. Credit that covers everything needs no sheet. Closing
// the sheet cancels the payment and gives any credit back. We only say
// "nothing was charged" when the website confirms the cancel
// (/api/app/checkout/cancel answers "cancelled" | "paid" | "pending").
// One at a time: a second one would cancel the first one's payment.
let paying = false;
export async function runCheckout(what: CheckoutWhat): Promise<CheckoutResult> {
  if (paying) throw new Error("A payment is already open. Finish or close it first.");
  paying = true;
  try {
    return await checkout(what);
  } finally {
    paying = false;
  }
}
async function checkout(what: CheckoutWhat): Promise<CheckoutResult> {
  const r = await api<CheckoutStart>("/api/app/checkout", { body: { ...what, rules: true }, late: "This is taking too long. It may have gone through: check your packages before you pay again." });
  if (r.paid) return { status: "paid", orderId: r.orderId };
  const target = r.topUpId ? { topUpId: r.topUpId } : { orderId: r.orderId };
  // "unknown" when the cancel call itself failed (e.g. no connection).
  const cancel = async (): Promise<string> => {
    try {
      return (await api<{ status: string }>("/api/app/checkout/cancel", { body: target })).status;
    } catch {
      return "unknown";
    }
  };
  if (!r.clientSecret || !r.publishableKey) {
    await cancel();
    throw new Error("Card payments aren't available right now. Please try again later.");
  }
  const { publishableKey, clientSecret } = r;
  const start = async () => {
    await initStripe({ publishableKey, merchantIdentifier: "merchant.com.mentorsmd.app", urlScheme: "mentorsmd" });
    return initPaymentSheet({
      paymentIntentClientSecret: clientSecret,
      merchantDisplayName: "MentorsMD",
      applePay: { merchantCountryCode: "US" },
      googlePay: { merchantCountryCode: "US", currencyCode: "USD", testEnv: publishableKey.startsWith("pk_test") },
      returnURL: "mentorsmd://stripe-redirect",
      style: "automatic",
    });
  };
  const init = await start().catch(() => ({ error: { message: "Couldn't open the payment. Please try again." } }));
  if (init.error) {
    // The sheet never opened, so nothing could be paid.
    await cancel();
    throw new Error(init.error.message || "Couldn't open the payment. Please try again.");
  }
  const res = await presentPaymentSheet();
  if (res.error) {
    // Closed without paying (or it failed): cancel it, unless it went through after all.
    const s = await cancel();
    if (s === "paid") return { status: "paid", orderId: r.orderId };
    if (s !== "cancelled") return { status: "checking", orderId: r.orderId };
    if (String(res.error.code) === "Canceled") return { status: "cancelled", orderId: r.orderId };
    throw new Error(res.error.message ? `${res.error.message} Nothing was charged.` : "The payment didn't go through. Nothing was charged.");
  }
  const done = await api<{ status: string }>("/api/app/checkout/confirm", { body: target }).catch(() => ({ status: "pending" }));
  return { status: done.status === "paid" ? "paid" : "pending", orderId: r.orderId };
}

export type PayItem = {
  what: CheckoutWhat;
  title: string; // what's being bought, e.g. "3 hours with Jordan"
  mentorName: string;
  priceCents: number;
  // After paying (or "still confirming"). Defaults to opening the package.
  onPaid?: (r: CheckoutResult) => void;
  // When we can't tell yet whether it was paid. Defaults to your packages.
  onChecking?: () => void;
  // When it didn't go through (the pay sheet opens again with the reason).
  onFailed?: () => void;
};

// Paying for an offer, a single call or more hours: what it costs, the
// MentorsMD credit applied first, then Stripe's payment sheet.
export function usePaySheet() {
  const { openSheet } = useOverlay();
  return (item: PayItem) => openSheet(() => <PaySheet item={item} />);
}
// `failed`: why the last try didn't go through, when the sheet opens again.
function PaySheet({ item, failed }: { item: PayItem; failed?: string }) {
  const c = useColors();
  const { openSheet, closeSheet, toast, setCover } = useOverlay();
  const router = useRouter();
  const credit = useApi<{ balanceCents: number }>("/api/me/credit");
  const [busy, setBusy] = useState(false);
  // A package: what it's for, asked here before paying.
  const asks = item.what.type === "offer";
  const [plan, setPlan] = useState<Plan>((item.what.type === "offer" && item.what.plan) || { services: [], note: "" });
  const [missing, setMissing] = useState<string | null>(null);
  const [rules, setRules] = useState(false);
  // Not the same as "no credit": the website still uses any credit first.
  const creditUnknown = !!credit.error && !credit.data;
  const balance = credit.data?.balanceCents || 0;
  const split = splitCredit(item.priceCents, balance);
  const pay = async () => {
    const need = asks ? planProblem(plan) : null;
    setMissing(need);
    if (need) return;
    const what = item.what.type === "offer" ? { ...item.what, plan } : item.what;
    setBusy(true);
    try {
      // Stripe's sheet can't open over this one.
      closeSheet();
      setCover(split.chargeCents > 0 ? "Opening payment…" : "Paying with your credit…");
      if (split.chargeCents > 0) await wait(450);
      const r = await runCheckout(what);
      setCover(null);
      if (r.status === "cancelled") return toast("Payment cancelled. Nothing was charged.");
      if (r.status === "checking") {
        toast(CHECKING_MESSAGE);
        if (item.onChecking) item.onChecking();
        else router.push("/student/packages");
        return;
      }
      toast(r.status === "paid" ? (split.chargeCents ? "Payment received." : "Paid with your MentorsMD credit.") : "Confirming your payment with Stripe… it shows up in a few seconds.");
      if (item.onPaid) item.onPaid(r);
      else router.push(`/student/package/${r.orderId}`);
    } catch (e) {
      // Back to this sheet with the reason, once Stripe's sheet has closed.
      item.onFailed?.();
      const why = errorText(e);
      setCover(null);
      await wait(450);
      openSheet(() => <PaySheet item={{ ...item, what }} failed={why} />);
    } finally {
      setCover(null);
      setBusy(false);
    }
  };
  return (
    <>
      <RowV style={{ justifyContent: "space-between" }}><H>Pay MentorsMD</H><Small>Secured by Stripe</Small></RowV>
      <Card>
        <RowV style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
          <View style={{ flex: 1 }}><Note ink>{item.title}</Note>{item.title.includes(item.mentorName.split(" ")[0]) ? null : <Small>with {item.mentorName}</Small>}</View>
          <Price>{dollars(item.priceCents)}</Price>
        </RowV>
        {credit.loading && !credit.data ? <Small>Checking your MentorsMD credit…</Small> : null}
        {split.creditCents ? <RowV style={{ justifyContent: "space-between" }}><SS>MentorsMD credit</SS><TT>−{dollars(split.creditCents)}</TT></RowV> : null}
        <RowV style={{ justifyContent: "space-between", borderTopWidth: 1, borderColor: c.line, paddingTop: 10 }}>
          <TT style={{ fontSize: 16 }}>{split.chargeCents ? "You pay" : "Nothing to pay by card"}</TT>
          <Price style={{ fontSize: 16 }}>{dollars(split.chargeCents)}</Price>
        </RowV>
      </Card>
      {creditUnknown ? (
        <Card tone="warn">
          <Note ink>We couldn’t check your MentorsMD credit. If you have any, it’s still used first, so your card may be charged less than this.</Note>
          <Btn kind="line" sm label="Check Again" disabled={credit.loading} onPress={credit.reload} />
        </Card>
      ) : null}
      {asks ? <PlanPicker plan={plan} onChange={(p) => { setPlan(p); setMissing(null); }} label="What Are You Buying Hours For?" /> : null}
      {asks ? <Small>We’ll start the files for it in your Notebook, shared with {item.mentorName.split(" ")[0]}.</Small> : null}
      <RulesPenalty role="BUYER" />
      <TickBox on={rules} onPress={() => setRules((r) => !r)} label={checkoutTick(item.mentorName.split(" ")[0])}>{checkoutTick(item.mentorName.split(" ")[0])}</TickBox>
      {missing || failed ? <Small style={{ color: c.danger }}>{missing || failed}</Small> : null}
      <Btn kind="dark" label={busy ? "Opening…" : creditUnknown ? "Continue to Pay" : split.chargeCents ? `Pay ${dollars(split.chargeCents)}` : "Pay with Credit"} disabled={busy || !rules || (credit.loading && !credit.data)} onPress={pay} />
      <Btn kind="line" label="Cancel" onPress={closeSheet} />
      <Small>You pay MentorsMD, not the mentor. MentorsMD credit is used first. Unused hours aren’t refunded if you finish early; every hour used is logged on your package page.</Small>
    </>
  );
}

// ---------- picking a time ----------
const dayKey = (iso: string) => new Date(iso).toDateString();
// Open times grouped by day (in the phone's time zone): day chips, then times.
export function SlotPicker({ slots, value, onChange }: { slots: string[]; value: string | null; onChange: (iso: string) => void }) {
  const c = useColors();
  const days = Array.from(new Set(slots.map(dayKey)));
  const [day, setDay] = useState(days[0] || "");
  const cur = days.includes(day) ? day : days[0];
  const times = slots.filter((s) => dayKey(s) === cur);
  const pick = (on: boolean) => ({ borderWidth: 1, borderColor: on ? c.primary : c.edge, backgroundColor: on ? c.primary : c.surface });
  if (!slots.length) return null;
  return (
    <>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20, flexGrow: 0 }} contentContainerStyle={{ paddingHorizontal: 20, gap: 8 }}>
        {days.map((d) => {
          const dt = new Date(d);
          const on = d === cur;
          return (
            <Pressable key={d} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={dt.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })} onPress={() => setDay(d)}
              style={[{ width: 58, borderRadius: 9, paddingVertical: 8, alignItems: "center" }, pick(on)]}>
              <Text style={{ fontFamily: fonts.bodyMedium, fontSize: 12, color: on ? c.onPrimary : c.muted }}>{dt.toLocaleDateString("en-US", { weekday: "short" })}</Text>
              <Text style={{ fontFamily: fonts.display, fontSize: 22, color: on ? c.onPrimary : c.ink }}>{dt.getDate()}</Text>
              <Text style={{ fontFamily: fonts.body, fontSize: 10.5, color: on ? c.onPrimary : c.muted }}>{dt.toLocaleDateString("en-US", { month: "short" })}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {times.map((t) => {
          const on = value === t;
          return (
            <Pressable key={t} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => onChange(t)}
              style={[{ width: "31.5%", borderRadius: 9, paddingVertical: 12, alignItems: "center" }, pick(on)]}>
              <Text style={{ fontFamily: fonts.bodySemi, fontSize: 14, color: on ? c.onPrimary : c.ink }}>{fmtTime(t)}</Text>
            </Pressable>
          );
        })}
      </View>
    </>
  );
}

// ---------- moving or cancelling a call ----------
// A call from /api/me/calendar (or a package's calls).
export type MoveCall = { id: string; startTime: string; endTime: string; orderId: string | null; kind?: string | null; withName?: string; withId?: string };

// Move or cancel a booked call, for the student or the mentor. Package calls
// move to another open time (inside 24 hours a reason is needed, and it's
// sent as a message); free intro calls can only be cancelled.
export function MoveSheet({ call, onChanged }: { call?: MoveCall; onChanged?: () => void } = {}) {
  const c = useColors();
  const { closeSheet, toast } = useOverlay();
  const intro = call?.kind === "INTRO" || !call?.orderId;
  const slots = useApi<{ slots: string[] }>(call && !intro ? `/api/orders/${call.orderId}/slots?exclude=${encodeURIComponent(call.id)}` : null);
  const [pick, setPick] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<Warning[] | null>(null);
  const blocked = useBlocked(call?.withId);
  if (!call) {
    return (
      <>
        <H>Move This Call</H>
        <Note>Open a call from your calendar to move or cancel it.</Note>
        <Btn kind="line" label="Close" onPress={closeSheet} />
      </>
    );
  }
  const early = canChangeOnline(call);
  const canCancel = early || (blocked && new Date(call.startTime).getTime() > Date.now());
  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      closeSheet();
      onChanged?.();
      toast(done);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  // Within 24 hours the reason is sent as a message, so the website's
  // message-safety warnings can come back: show them, then "Send anyway".
  const move = async (ack = false) => {
    if (!pick) return setError("Pick a new time.");
    if (!early && reason.trim().length < 20) return setError("Please say why you need to move it (at least 20 characters).");
    setBusy(true);
    setError(null);
    try {
      await api(`/api/orders/${call.orderId}/calls`, { method: "PATCH", body: { bookingId: call.id, startTime: pick, ...(early ? {} : { reason: reason.trim(), acknowledgeWarnings: ack }) } });
      closeSheet();
      onChanged?.();
      toast(`Call moved to ${fmtDateTime(pick)}. You both got an email.`);
    } catch (e) {
      const w = warningsOf(e);
      if (w) setWarnings(w);
      else setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const cancel = () =>
    run(
      () => (intro ? api(`/api/intro-calls/${encodeURIComponent(call.id)}`, { method: "DELETE" }) : api(`/api/orders/${call.orderId}/calls`, { method: "DELETE", body: { bookingId: call.id } })),
      intro ? "Intro call cancelled. You can book a new time." : "Call cancelled. Its hours are back on the package."
    );
  return (
    <>
      <H>{intro ? "Your Intro Call" : "Move This Call"}</H>
      <Note>{fmtDateTime(call.startTime)}{call.withName ? ` · with ${call.withName}` : ""}</Note>
      {intro ? (
        canCancel ? <Note>{blocked ? "You and this person can’t call each other any more. Cancel the call below." : "Intro calls can’t be moved. Cancel it and book a new time instead."}</Note> : <Note>It’s less than 24 hours away, so it can’t be cancelled in the app. Message the other person, or contact us.</Note>
      ) : blocked ? <Note>You and this person can’t call each other any more.{canCancel ? " Cancel the call and its hours go back on the package." : ""}</Note> : (
        <>
          <Note>{early ? "It’s more than 24 hours away, so no reason is needed." : "It’s less than 24 hours away: say why you need to move it. Your reason is sent as a message."}</Note>
          {slots.loading && !slots.data ? <Loading label="Loading open times" /> : slots.error ? (
            <LoadError error={slots.error} onRetry={slots.reload} title="Couldn’t Load Open Times" />
          ) : slots.data && !slots.data.slots.length ? <Note>No open times right now. Message the other person to find one.</Note> : slots.data ? (
            <SlotPicker slots={slots.data.slots} value={pick} onChange={setPick} />
          ) : null}
          {!early ? <Field label="Why Do You Need to Move It?" value={reason} onChange={setReason} multiline /> : null}
          {warnings ? <WarningsCard warnings={warnings} busy={busy} onEdit={() => setWarnings(null)} onSendAnyway={() => move(true)} /> : null}
          <Btn kind="dark" label={busy ? "Saving…" : pick ? `Move to ${fmtDateTime(pick)}` : "Pick a New Time"} disabled={busy || !pick} onPress={() => move(false)} />
        </>
      )}
      {error ? <Small style={{ color: c.danger }}>{error}</Small> : null}
      {canCancel ? <Link red label={intro ? "Cancel the Intro Call" : "Cancel the Call"} onPress={busy ? undefined : cancel} /> : !intro ? <Small>Calls can’t be cancelled in the app within 24 hours of the start.</Small> : null}
      <Btn kind="line" label="Close" onPress={closeSheet} />
    </>
  );
}

function DeleteSheet() {
  const c = useColors();
  const { closeSheet, toast } = useOverlay();
  const { forget } = useAuth();
  const router = useRouter();
  const check = useApi<{ allowed: boolean; blockers: string[]; creditCents: number; hasPassword: boolean; keeps?: "student" | "mentor" | null }>("/api/me/delete-account");
  const [v, setV] = useState("");
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const d = check.data;
  const go = async () => {
    if (v.trim().toUpperCase() !== "DELETE") return setError("Type DELETE to confirm.");
    setBusy(true);
    setError(null);
    try {
      await api("/api/me/delete-account", { body: { confirm: "DELETE", password: d?.hasPassword ? pw : undefined } });
      closeSheet();
      await forget();
      router.replace("/");
      toast("Your account was deleted");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <H style={{ color: c.danger }}>Delete My Account</H>
      {check.loading && !d ? <Loading /> : check.error && !d ? (
        <>
          <LoadError error={check.error} onRetry={check.reload} />
          <Btn kind="line" label="Close" onPress={closeSheet} />
        </>
      ) : d && !d.allowed ? (
        <>
          <Card tone="warn">{d.blockers.map((b) => <Note key={b} style={{ color: c.warnFg }}>{b}</Note>)}</Card>
          <Btn kind="line" label="OK" onPress={closeSheet} />
        </>
      ) : d ? (
        <>
          <Note>This happens right away and can’t be undone.{d.keeps ? ` Only your ${d.keeps === "student" ? "mentor" : "student"} account is deleted. Your ${d.keeps} account and sign-in stay.` : ""}</Note>
          <Card tone="warn"><Note style={{ color: c.warnFg }}>{d.creditCents ? `Your ${dollars(d.creditCents)} MentorsMD credit will be lost. ` : ""}Messages you sent will show as “Deleted user”. Receipts are kept for tax records.</Note></Card>
          {d.hasPassword ? <Field label="Your Password" value={pw} onChange={setPw} secure /> : null}
          <Field label="Type DELETE to Confirm" value={v} onChange={setV} placeholder="DELETE" />
          {error ? <Small style={{ color: c.danger }}>{error}</Small> : null}
          <Btn kind="red" label={busy ? "Deleting…" : "Delete My Account"} disabled={busy} onPress={go} />
          <Btn kind="line" label="Keep My Account" onPress={closeSheet} />
        </>
      ) : null}
    </>
  );
}

type AppSessionRow = { id: string; platform: string; deviceName: string | null; lastUsedAt: string; current: boolean };

// Settings for students and mentors: who's signed in, phones signed in,
// password and 2-step (on the website), sign out, delete the account.
// "Switch to Mentor" / "Switch to Student" on the More screen, for people
// with both accounts. Nothing for everyone else.
export function SwitchSideRow() {
  const nav = useApi<{ otherSide?: { role: "BUYER" | "SELLER"; unread: number } | null }>("/api/me/nav");
  useRefresh(nav.reload);
  const { switchSide } = useAuth();
  const { toast } = useOverlay();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const other = nav.data?.otherSide;
  if (!other) return null;
  const go = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const r = await switchSide(other.role);
      if (r.status === "needs-code") router.push({ pathname: "/two-step", params: { challenge: r.challenge, method: r.method, email: r.email } });
      // The first screen opens the other area.
      else router.dismissTo("/");
    } catch (e) {
      toast(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const name = other.role === "SELLER" ? "Mentor" : "Student";
  return <Row tt={busy ? "Switching…" : `Switch to ${name}`} ss={other.unread > 0 ? `${other.unread} unread message${other.unread === 1 ? "" : "s"} there` : `Open your ${name.toLowerCase()} account`} onPress={go} />;
}

export function SettingsBody({ role }: { role: "student" | "mentor" }) {
  const { user, signOut } = useAuth();
  const { toast, openSheet } = useOverlay();
  const router = useRouter();
  const confirm = useConfirm();
  const [leaving, setLeaving] = useState(false);
  const phones = useApi<{ sessions: AppSessionRow[] }>("/api/app/sessions");
  const phoneName = (d: AppSessionRow) => d.deviceName || (d.platform === "ANDROID" ? "Android Phone" : "iPhone");
  const endPhone = (d: AppSessionRow) =>
    confirm({
      title: "Sign Out This Phone?",
      body: `${phoneName(d)}. You’ll need your password to sign in on it again.`,
      confirmLabel: "Sign Out",
      danger: true,
      onConfirm: async () => {
        await api("/api/app/sessions", { body: { action: "sign-out", id: d.id } });
        phones.reload();
        toast("That phone is signed out");
      },
    });
  const settingsUrl = SITE + (role === "mentor" ? "/dashboard/settings" : "/account");
  const out = async () => {
    setLeaving(true);
    await signOut();
    router.replace("/");
    toast("Signed out");
  };
  const name = user?.name || "";
  const rows = phones.data?.sessions || [];
  return (
    <>
      <Card row><Av init={initialsOf(name)} /><Grow><TT>{name}</TT><SS>{user?.email}</SS></Grow></Card>
      <Sec>
        <Eyebrow>Sign-In and Security</Eyebrow>
        <View>
          <Row tt="Change Password" ss="Opens mentorsmd.com" onPress={() => WebBrowser.openBrowserAsync(settingsUrl)} />
          <Row tt="2-Step Sign-In" ss="Set it up or change it on mentorsmd.com" onPress={() => WebBrowser.openBrowserAsync(settingsUrl)} last />
        </View>
      </Sec>
      <Sec>
        <Eyebrow>Phones Signed In</Eyebrow>
        {phones.loading && !phones.data ? <Loading /> : phones.error && !phones.data ? <LoadError error={phones.error} onRetry={phones.reload} /> : (
          <View>
            {rows.map((d, i) => (
              <Row key={d.id} tt={phoneName(d)} ss={d.current ? "This phone" : `Last used ${fmtDay(d.lastUsedAt)}`} chevron={false} last={i === rows.length - 1}
                rr={!d.current ? <Link red label="Sign Out" onPress={() => endPhone(d)} /> : undefined} />
            ))}
          </View>
        )}
      </Sec>
      <Btn kind="line" label={leaving ? "Signing Out…" : "Sign Out"} disabled={leaving} onPress={out} />
      <Link red style={{ alignSelf: "center" }} label="Delete My Account" onPress={() => openSheet(() => <DeleteSheet />)} />
      <RowV style={{ justifyContent: "center", gap: 16 }}>
        <Link label="Terms" onPress={() => WebBrowser.openBrowserAsync(SITE + "/terms")} />
        <Link label="Privacy" onPress={() => WebBrowser.openBrowserAsync(SITE + "/privacy")} />
        <Link label="Help" onPress={() => WebBrowser.openBrowserAsync(SITE + "/contact")} />
      </RowV>
      <Small style={{ textAlign: "center" }}>MentorsMD app {Constants.expoConfig?.version || ""} · {role === "mentor" ? "Mentor" : "Student"} account</Small>
    </>
  );
}

export function SettingsScreenBody({ role }: { role: "student" | "mentor" }) {
  return (
    <>
      <Hdr title="Settings" />
      <SettingsBody role={role} />
    </>
  );
}


// A call from /api/me/calendar.
export type CalCall = MoveCall & { title: string; withName: string; withId: string; withRole: string; withPhotoUrl?: string | null; disputed?: boolean };

// An upcoming call: the date, who and what, and Join once the room is open
// (10 minutes before the start until 30 minutes after the end).
// `onPress` opens the call's options from the call's name and time (Join and
// Move stay their own buttons, so a screen reader reaches them too).
export function CallCard({ call, onMove, onPress }: { call: CalCall; onMove?: () => void; onPress?: () => void }) {
  const router = useRouter();
  const open = joinState(call) === "open";
  const mins = callMinutes(call);
  const intro = call.kind === "INTRO";
  const what = (
    <>
      <DateBox dow={dow(call.startTime)} day={dayNum(call.startTime)} />
      <Grow>
        <TT numberOfLines={2}>{call.withName} · {intro ? "Free intro call" : call.title}</TT>
        <SS>{fmtTime(call.startTime)} · {mins} min{open ? "" : ` · Join opens ${JOIN_OPENS_MINUTES_BEFORE} min before`}</SS>
      </Grow>
    </>
  );
  return (
    <Card row>
      {onPress ? <Pressable accessibilityRole="button" onPress={onPress} style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 12 }}>{what}</Pressable> : what}
      {open ? <Btn kind="dark" sm label="Join" onPress={() => router.push(`/call/${call.id}`)} /> : onMove ? <Link label={intro ? "Change" : "Move"} onPress={onMove} /> : null}
    </Card>
  );
}

// One stable function that runs several reloads (for useRefresh).
export function useCallbackAll(...fns: (() => void)[]) {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useCallback(() => fns.forEach((f) => f()), fns);
}
