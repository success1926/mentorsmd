import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { SlotPicker, usePaySheet } from "../../components/shared";
import { Btn, Card, Hdr, LoadError, Loading, Note, Row, Screen, Seg, Small, TT } from "../../components/ui";
import { api, ApiError, dollars, errorText, useApi } from "../../lib/api";
import { useOverlay } from "../../lib/overlay";
import { shortHours } from "../../lib/orders";
import { useColors } from "../../lib/theme";
import { firstName, fmtDateTime, localZone } from "../../lib/format";

type Slots = { slots: string[]; hasAvailability: boolean; bookingWindowDays?: number; timeZone: string; packages?: { id: string; title: string; left: number }[]; payPerCall?: { available: boolean; price30: number; price60: number } | null };

const LATE = "This is taking too long. Your call may have been booked: check your Calendar before you book again.";

// Book a call with a mentor:
//   kind=intro  the free 15-minute intro call (/api/mentors/[id]/intro-slots, /api/intro-calls)
//   o=<order>   30 or 60 minutes from that package's hours (/api/orders/[id]/slots and /calls)
//   kind=call   from any package with this mentor that has hours left, or
//               paid for on its own (/api/mentors/[id]/call-slots, /book-call, app checkout)
export default function Book() {
  const p = useLocalSearchParams<{ m: string; kind?: string; o?: string; name?: string; left?: string }>();
  const c = useColors();
  const router = useRouter();
  const { toast } = useOverlay();
  const pay = usePaySheet();
  const intro = p.kind === "intro";
  const orderId = p.o || "";
  const left = p.left ? Number(p.left) : undefined;
  const [minutes, setMinutes] = useState<30 | 60>(left !== undefined && left < 60 ? 30 : 60);
  const [picked, setSlot] = useState<string | null>(null);
  const [pkg, setPkg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mentorName = p.name || "your mentor";
  const mf = firstName(p.name) || "your mentor";
  const url = intro
    ? `/api/mentors/${encodeURIComponent(p.m)}/intro-slots`
    : orderId
      ? `/api/orders/${encodeURIComponent(orderId)}/slots?minutes=${minutes}`
      : `/api/mentors/${encodeURIComponent(p.m)}/call-slots?minutes=${minutes}`;
  const q = useApi<Slots>(url);
  const d = q.data;
  // Right after 30/60 changes, the old times are for the other length: not shown.
  const slots = q.fresh && d ? d.slots : null;
  // A time that's gone (just taken) is no longer picked.
  const slot = picked && slots?.includes(picked) ? picked : null;
  const fitting = (d?.packages || []).filter((x) => x.left >= minutes);
  const chosen = orderId || (fitting.find((x) => x.id === pkg) || fitting[0])?.id || "";
  const payPerCall = !intro && !orderId && !chosen;
  const ppc = d?.payPerCall;
  const price = ppc ? (minutes === 60 ? ppc.price60 : ppc.price30) : 0;
  const tooShort = !!orderId && left !== undefined && left < minutes;

  const booked = (when: string) => {
    router.back();
    toast(`${intro ? "Free intro call booked" : "Call booked"}: ${fmtDateTime(when)}. You both got a calendar invite.`);
  };
  const book = async () => {
    if (!slot) return;
    setError(null);
    if (payPerCall) {
      if (!ppc?.available) return setError(`Buying unlocks once ${mf} replies to your message, or after your free intro call.`);
      return pay({
        what: { type: "call", mentorId: p.m, start: slot, minutes },
        title: `${minutes === 60 ? "1-hour call" : "30-minute call"} · ${fmtDateTime(slot)}`,
        mentorName,
        priceCents: price,
        onPaid: (r) => router.replace(`/student/package/${r.orderId}`),
        onFailed: q.reload,
      });
    }
    setBusy(true);
    try {
      if (intro) await api("/api/intro-calls", { body: { mentorId: p.m, startTime: slot }, late: LATE });
      else if (orderId) await api(`/api/orders/${encodeURIComponent(orderId)}/calls`, { body: { startTime: slot, minutes }, late: LATE });
      else await api(`/api/mentors/${encodeURIComponent(p.m)}/book-call`, { body: { startTime: slot, minutes, orderId: chosen }, late: LATE });
      booked(slot);
    } catch (e) {
      setError(errorText(e));
      // The website said no (often: that time was just taken), so pick again.
      if (e instanceof ApiError && e.status) setSlot(null);
      q.reload();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Hdr title={intro ? "Free Intro Call" : "Book a Call"} sub={p.name || undefined} />
      <Note>
        {intro
          ? `15 minutes on video with ${mf} to see if you’re a good fit. Free, one intro call per mentor.`
          : orderId
            ? `${minutes === 60 ? "1 hour" : "30 minutes"} on ${mf}’s calendar, taken from your package hours. No payment needed.${left !== undefined ? ` You have ${shortHours(left)} left.` : ""}`
            : `30 or 60 minutes on ${mf}’s calendar.`}
      </Note>
      {!intro ? <Seg options={[[30, "30 minutes"], [60, "60 minutes"]]} value={minutes} onChange={(v) => { setMinutes(v); setSlot(null); setError(null); }} /> : null}
      {tooShort ? <Card tone="warn"><Note>Not enough hours left for a {minutes}-minute call. Pick 30 minutes, or add hours on the package page.</Note></Card> : null}

      {!intro && !orderId && d ? (
        fitting.length ? (
          <View>
            <Small>Uses hours from:</Small>
            {fitting.map((x, i) => <Row key={x.id} tt={x.title} ss={`${shortHours(x.left)} left`} chevron={false} last={i === fitting.length - 1} rr={chosen === x.id ? <TT style={{ color: c.primary }}>✓</TT> : undefined} onPress={() => setPkg(x.id)} />)}
          </View>
        ) : ppc ? (
          <Card tone="tint"><Note ink>No hours left with {mf}. Pay for this call on its own: {dollars(price)} at {dollars(ppc.price60)}/hr.</Note>{!ppc.available ? <Small>Buying unlocks once {mf} replies to your message, or after your free intro call.</Small> : null}</Card>
        ) : null
      ) : null}

      <Small>Times are in your time zone{localZone() ? ` (${localZone().replace(/_/g, " ")})` : ""}.</Small>
      {q.loading && !slots ? <Loading label="Loading open times" /> : null}
      {q.error && !q.loading && !slots ? <LoadError error={q.error} onRetry={q.reload} title="Couldn’t Load Open Times" /> : null}
      {d && slots && !slots.length ? (
        <Card><Note>{d.hasAvailability === false ? `${mf} hasn’t set call hours yet. Message them to find a time.` : `No open times in the next ${d.bookingWindowDays || 60} days. Message ${mf} to find one.`}</Note></Card>
      ) : null}
      {slots?.length ? <SlotPicker slots={slots} value={slot} onChange={(t) => { setSlot(t); setError(null); }} /> : null}
      {slots?.length ? <Small>Moving a call inside 24 hours needs a reason. The Join button opens 10 minutes before the start.</Small> : null}
      {error ? <Small style={{ color: c.danger }}>{error}</Small> : null}
      <Btn kind="dark" disabled={!slot || busy || tooShort} label={busy ? "Booking…" : !slot ? "Pick a Time" : payPerCall ? `Book and Pay ${dollars(price)}` : `Book ${fmtDateTime(slot)}`} onPress={book} />
    </Screen>
  );
}
