import { PlanCard } from "../../../components/plan";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { AttachPicker, FileChip, type Attached } from "../../../components/attach";
import { HoursCard, HoursLog, KIND_LABEL, SharedFiles } from "../../../components/package";
import { useTick } from "../../../components/paint";
import { useSafetySheet } from "../../../components/safety";
import { CallCard, type CalCall } from "../../../components/shared";
import { Btn, Btns2, Card, Chip, Eyebrow, Field, FieldLabel, H, Half, Hdr, KV, Link, LoadError, Loading, Note, RowV, Screen, Sec, Seg, Small, SS, StatusBadge, TT } from "../../../components/ui";
import { CallSheet, DayChips, ErrText, WarningsCard, useConfirm, useReloadOnFocus, warningsOf, type Warning } from "../../../components/mentorSheets";
import { api, dollars, errorText, useApi } from "../../../lib/api";
import { useOverlay } from "../../../lib/overlay";
import { mentorShare, PLATFORM_FEE_PERCENT } from "../../../lib/fee";
import { finishPhase, hoursLabel, hoursSummary, hoursToRespond, isLowOnHours, markCompleteBlocker, priceFor, respondIn, shortHours, TOP_UP_HOURS } from "../../../lib/orders";
import { dayString, firstName, fmtDay } from "../../../lib/format";

// One package (the website's /orders/[id] for the mentor): hours used and
// left, log written work, suggest more hours, calls, the hours log and
// "Mark work complete".
export default function MentorPackage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useApi<{ order: any }>(`/api/orders/${encodeURIComponent(id)}`);
  useReloadOnFocus(q.reload);
  useTick();
  const o = q.data?.order;
  if (q.loading && !o) return <Screen><Hdr title="Package" /><Loading /></Screen>;
  if (!o) return <Screen><Hdr title="Package" /><LoadError error={q.error || "Package not found"} onRetry={q.reload} title="Couldn’t Load This Package" /></Screen>;
  return <HoursPackage o={o} reload={q.reload} />;
}

function Safety({ o, reload }: { o: any; reload: () => void }) {
  const safety = useSafetySheet();
  const name = o.buyer?.name || "Student";
  return (
    <Sec>
      <Link label={`Report or Block ${firstName(name) || "this student"}`} onPress={() => safety({ userId: o.buyerId, name, conversationId: o.conversationId || undefined, orderId: o.id }, () => reload())} />
      <Small>Asked to do something you’re not comfortable with? Tell us privately. You can also block them, which stops messages and calls until we’ve looked into it.</Small>
    </Sec>
  );
}

function HoursPackage({ o, reload }: { o: any; reload: () => void }) {
  const router = useRouter();
  const { openSheet, toast } = useOverlay();
  const confirm = useConfirm();
  const phase = finishPhase(o);
  const h = hoursSummary(o);
  const title = o.packageTitle || o.gig?.title || "Package";
  const who = firstName(o.buyer?.name) || "The student";
  const upcoming = h.upcoming;
  const blocker = markCompleteBlocker({ ...o, upcomingCalls: upcoming.length });
  const earned = mentorShare(priceFor(h.used, o.rateCents || 0));
  const unused = mentorShare(priceFor(h.left, o.rateCents || 0));
  const left = hoursToRespond(o);
  const low = isLowOnHours(o);

  const markComplete = () =>
    confirm({
      title: `Mark ${title} Complete?`,
      body: `${who} then has 48 hours to approve it or ask for one last call or revision.`,
      confirmLabel: "Mark Complete",
      onConfirm: async () => {
        await api(`/api/orders/${encodeURIComponent(o.id)}/finish`, { body: { action: "MARK_COMPLETE" } });
        toast(`${who} has 48 hours to respond`);
        reload();
      },
    });

  return (
    <Screen>
      <Hdr title={o.buyer?.name || "Student"} sub={`${KIND_LABEL[o.kind] || "Package"} · ${title}`} />
      <RowV gap={8} style={{ flexWrap: "wrap" }}>
        <StatusBadge order={o} audience="mentor" />
        {o.buyer?.minorStatus ? <Chip label="Under 18" tone="gray" /> : null}
        {low ? <Chip label="Running Low" tone="warn" /> : null}
      </RowV>
      {o.buyer?.minorStatus ? <Card tone="tint"><TT>Student Under 18</TT><Note>Their parent gave consent and gets a receipt for every order. Calls may be recorded.</Note></Card> : null}

      {phase === "AWAITING_STUDENT" && left !== null ? (
        <Card tone="tint"><Note ink>You marked this complete. {who} has {respondIn(left)} to respond; it’s approved automatically after that.</Note></Card>
      ) : null}
      {phase === "WORKING" && o.lastRequestNote && (o.lastCallUsedAt || o.lastRevisionUsedAt) ? (
        <Card tone="warn">
          <TT>{who} Asked for {o.lastCallUsedAt ? "One Last Call" : "One Last Revision"}</TT>
          <Note ink>{o.lastRequestNote}</Note>
          <Small>When it’s done, mark the work complete again. They’ll then have 48 hours to approve.</Small>
        </Card>
      ) : null}
      {phase === "DISPUTED" ? <Card tone="danger"><TT>Disputed</TT><Note>This order has an open dispute. An admin will resolve it. Hours on this package are held until the dispute is decided.</Note></Card> : null}
      {phase === "APPROVED" ? <Card tone="tint"><Note ink>{o.autoApproved ? "Approved automatically after 48 hours." : "Approved."} Your earnings for it, including unused hours, are paid with the monthly payout on the 24th.</Note></Card> : null}

      {phase === "WORKING" ? (
        <>
          <Btns2>
            <Half><Btn kind="dark" label="Log Written Work" disabled={h.left < 30} onPress={() => openSheet(() => <LogWorkSheet o={o} onLogged={reload} />)} /></Half>
            <Half><Btn kind="line" label="Message" disabled={!o.conversationId} onPress={() => router.push(`/mentor/chat/${o.conversationId}`)} /></Half>
          </Btns2>
          {h.left < 30 ? <Small>No hours left to log. The student can add hours.</Small> : null}
        </>
      ) : o.conversationId ? <Btn kind="line" label={`Message ${who}`} onPress={() => router.push(`/mentor/chat/${o.conversationId}`)} /> : null}

      <PlanCard order={o} them={who} student={false} open={phase === "WORKING" || phase === "AWAITING_STUDENT"} onChanged={reload} />

      <HoursCard h={h} rateCents={o.rateCents}>
        <SS>Calls {shortHours(h.usedCalls)} · Written {shortHours(h.usedWritten)}</SS>
        {phase === "WORKING" ? (
          <Card tone={low ? "warn" : "tint"}>
            <Note ink>{low ? `${who} has ${shortHours(h.left)} left (booked calls count as used). We’ve emailed them a reminder that they can add hours. If the work needs more time than that, suggest how many more hours you expect.` : `Need more time? Suggest how many more hours you expect.`}</Note>
            <Btn sm kind="line" label="Suggest More Hours" onPress={() => openSheet(() => <SuggestHoursSheet o={o} />)} />
          </Card>
        ) : null}
      </HoursCard>

      {upcoming.length ? (
        <Sec>
          <Eyebrow>Calls</Eyebrow>
          {upcoming.map((b: any) => {
            const call: CalCall = { id: b.id, startTime: b.startTime, endTime: b.endTime, kind: b.kind || "ORDER", orderId: o.id, title, withName: o.buyer?.name || "Student", withId: o.buyerId, withRole: "student", disputed: o.disputed };
            const options = () => openSheet(() => <CallSheet call={call} onChanged={reload} />);
            return <CallCard key={b.id} call={call} onPress={options} onMove={o.disputed ? undefined : options} />;
          })}
          <Small>Tap a call to reschedule or cancel it.</Small>
        </Sec>
      ) : null}

      <HoursLog entries={o.hourEntries || []} empty="Nothing logged yet. Held calls are added automatically; log written work here." />

      <SharedFiles files={o.files || []} themId={o.buyerId} them={who} />

      <Card>
        <TT>Your Totals</TT>
        <View>
          <KV k="Hours Used" v={shortHours(h.used)} />
          <KV k="Hours Left" v={shortHours(h.left)} />
          <KV k="Calls Held" v={String(h.callsHeld)} />
          <KV k="Earned So Far" v={dollars(earned)} />
          {h.left > 0 && phase !== "CLOSED" ? <KV k="Unused Hours, Paid on Approval" v={dollars(unused)} /> : null}
        </View>
        <Small>You earn {100 - PLATFORM_FEE_PERCENT}% of each hour, paid monthly on the 24th.</Small>
      </Card>

      {phase === "WORKING" ? (
        <Card>
          <Btn kind="dark" label="Mark Work Complete" disabled={!!blocker} onPress={markComplete} />
          <Small>{blocker || "When you’re done (any time). The student then has 48 hours to approve, or to ask for one last call or revision."}</Small>
        </Card>
      ) : null}

      <Card>
        <TT>Details</TT>
        <View>
          <KV k="Bought" v={`${hoursLabel(o.minutesPurchased - (o.topUps || []).reduce((s: number, t: any) => s + t.minutes, 0))} · ${dollars(o.amount)}`} />
          {(o.topUps || []).map((t: any) => <KV key={t.id} k={`Hours Added ${t.paidAt ? fmtDay(t.paidAt) : ""}`} v={`${hoursLabel(t.minutes)} · ${dollars(t.amountCents)}`} />)}
          <KV k="Started" v={fmtDay(o.paidAt || o.createdAt)} />
        </View>
        {o.packageDescription ? <><Small style={{ marginTop: 6 }}>What’s Included</Small><Note>{o.packageDescription}</Note></> : null}
      </Card>

      <Safety o={o} reload={reload} />
    </Screen>
  );
}

// Log written work: { minutes: 30 | 60, workDate, note } (/api/orders/[id]/hours).
function LogWorkSheet({ o, onLogged }: { o: any; onLogged: () => void }) {
  const { closeSheet, toast } = useOverlay();
  const left = hoursSummary(o).left;
  const [minutes, setMinutes] = useState<30 | 60>(left >= 60 ? 60 : 30);
  const [day, setDay] = useState(dayString(new Date()));
  const [note, setNote] = useState("");
  const [file, setFile] = useState<Attached | null>(null);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    if (note.trim().length < 3) return setError("Add a short note about what you worked on");
    setBusy(true);
    setError(null);
    try {
      await api(`/api/orders/${encodeURIComponent(o.id)}/hours`, { body: { minutes, workDate: day, note: note.trim(), ...(file ? { fileUrl: file.path, fileName: file.name } : {}) }, late: "This is taking too long. Your work may have been logged: check the hours log on this package before you save it again." });
      closeSheet();
      toast(`Logged ${minutes} minutes. ${firstName(o.buyer?.name) || "The student"} gets an email.`);
      onLogged();
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  };
  return (
    <>
      <H>Log Written Work</H>
      <Seg options={([30, 60] as const).filter((m) => m <= left).map((m) => [m, `${m} min`] as [30 | 60, string])} value={minutes} onChange={setMinutes} />
      <View style={{ gap: 6 }}>
        <FieldLabel>The Day You Did the Work</FieldLabel>
        <DayChips value={day} onChange={setDay} from={-13} to={0} />
      </View>
      <Field label="What You Worked On" value={note} onChange={setNote} multiline placeholder="E.g. Commented on the second draft of the personal statement." />
      {file ? <FileChip name={file.name} onRemove={busy ? undefined : () => setFile(null)} /> : <AttachPicker target={{ orderId: o.id }} onBusy={setUploading} onDone={setFile} />}
      <Small>{shortHours(left)} left to log (booked calls count as used). The student sees every entry on their package page.</Small>
      <ErrText>{error}</ErrText>
      <Btn kind="dark" label={busy ? "Saving…" : uploading ? "Uploading Your File…" : `Log ${minutes} Minutes`} disabled={busy || uploading || minutes > left} onPress={save} />
      <Btn kind="line" label="Cancel" onPress={closeSheet} />
    </>
  );
}

// Suggest more hours: posts in the package's messages and emails the
// student a one-click "Add hours" (/api/orders/[id]/suggest-hours).
function SuggestHoursSheet({ o }: { o: any }) {
  const { closeSheet } = useOverlay();
  const [hours, setHours] = useState(2);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<Warning[] | null>(null);
  const [sent, setSent] = useState(false);
  const student = firstName(o.buyer?.name) || "your student";
  const rate = o.rateCents || 0;
  const send = async (ack = false) => {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/orders/${encodeURIComponent(o.id)}/suggest-hours`, { body: { hours, note: note.trim(), acknowledgeWarnings: ack } });
      setSent(true);
    } catch (e) {
      const w = warningsOf(e);
      if (w) setWarnings(w);
      else setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  if (sent)
    return (
      <>
        <H>Sent</H>
        <Note>We posted it in your messages with {student} and emailed them a button to add {hoursLabel(hours * 60)}. Nothing is charged unless they add them.</Note>
        <Btn kind="dark" label="Done" onPress={closeSheet} />
      </>
    );
  return (
    <>
      <H>Suggest More Hours</H>
      <Note>If the work will take longer than the hours left, let {student} know how many more you expect. They can add them in one click, at this package’s rate.</Note>
      <Seg options={TOP_UP_HOURS.map((n) => [n, `${n} h`] as [number, string])} value={hours} onChange={setHours} />
      {rate > 0 ? <SS>{hoursLabel(hours * 60)} × {dollars(rate)}/hr = {dollars(priceFor(hours * 60, rate))} for {student}</SS> : null}
      <Field label="Why, in a Sentence (Optional)" value={note} onChange={setNote} multiline placeholder="E.g. The secondaries for your top three schools will take about three more hours." />
      {warnings ? <WarningsCard warnings={warnings} busy={busy} onEdit={() => setWarnings(null)} onSendAnyway={() => send(true)} /> : null}
      <ErrText>{error}</ErrText>
      <Btn kind="dark" label={busy ? "Sending…" : `Suggest ${hours} Hour${hours === 1 ? "" : "s"}`} disabled={busy} onPress={() => send(false)} />
      <Btn kind="line" label="Cancel" onPress={closeSheet} />
    </>
  );
}
