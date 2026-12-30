"use client";

// Pieces shared by the hours-package pages (redesign Oct 2026,
// docs/redesign-2026-10.md sections 4, 5 and 8): the hours meter, "Book a
// call" (from hours, or pay-per-call), "Add Hours", the 48-hour decision
// banner, the package's own message thread with shared files, the hours
// log, and the mentor's "Log written work" form.
import { useBackFromStripe } from "@/lib/hooks/useBackFromStripe";
import { CheckoutRules } from "@/components/OnsiteRules";
import { PlanPicker } from "@/components/notebook/PlanPicker";
import type { Plan } from "@/lib/notebook/plan";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Modal } from "@/components/Modal";
import { Booker } from "@/components/Booker";
import { Icon, ICONS, StaffBadge } from "@/components/ui";
import { MessageText, SendWarnings, type SendWarning } from "@/components/Safety";
import { useConversation, SendError, stillToSend } from "@/lib/hooks/useConversation";
import { postJson } from "@/lib/postJson";
import { hoursSummary, isLowOnHours, shortHours, splitCredit, TOP_UP_HOURS } from "@/lib/hours";
import { finishPhase, hoursToRespond, studentActions } from "@/lib/finishing";
import { hoursLabel, priceFor } from "@/lib/pricing";
import { money } from "@/lib/options";
import { uploadFile } from "@/lib/upload";
import { useConfirm } from "@/components/ConfirmDialog";
import { fmtDateTime, fmtDay, firstName } from "@/lib/format";

export { postJson };

// Running low while the work is still going (not after "Mark work complete").
export const showLowHours = (order: any) => finishPhase(order) === "WORKING" && isLowOnHours(order);

// "Running low" pill: 1 hour or less left on an active package.
export function LowHoursBadge({ order }: { order: any }) {
  if (!showLowHours(order)) return null;
  return <span className="badge badge-warning">Running Low</span>;
}

// Hours left, as a bar: calls used, written work used, booked (reserved),
// left. The empty part turns amber when the package is running low.
export function HoursBar({ order, thin = false }: { order: any; thin?: boolean }) {
  const h = hoursSummary(order);
  const low = showLowHours(order);
  const pct = (m: number) => (h.purchased ? Math.min(100, (m / h.purchased) * 100) : 0);
  return (
    <div className={`hours-bar ${thin ? "thin" : ""} ${low ? "low" : ""}`} role="img" aria-label={`${shortHours(h.left)} left of ${shortHours(h.purchased)}${low ? ", running low" : ""}`}>
      <span className="seg calls" style={{ width: `${pct(h.usedCalls)}%` }} />
      <span className="seg written" style={{ width: `${pct(h.usedWritten)}%` }} />
      <span className="seg reserved" style={{ width: `${pct(h.reserved)}%` }} />
    </div>
  );
}

export function HoursMeter({ order }: { order: any }) {
  const h = hoursSummary(order);
  // Finished or refunded: nothing is "left" to use any more.
  const over = !!order.status && !["PENDING_PAYMENT", "IN_ESCROW"].includes(order.status);
  return (
    <div className="stack-sm">
      <div className="between" style={{ alignItems: "baseline" }}>
        <span><span className="stat-num" style={{ fontSize: 34 }}>{shortHours(over ? h.used : h.left)}</span> <span className="text-secondary">{over ? "used" : "left"} of {shortHours(h.purchased)}</span></span>
        <span className="row" style={{ gap: 8 }}><LowHoursBadge order={order} />{!over && <span className="text-muted small">{shortHours(h.used)} used</span>}</span>
      </div>
      <HoursBar order={order} />
      <div className="row-wrap small text-secondary" style={{ gap: 14 }}>
        <span className="row" style={{ gap: 6 }}><span className="dot calls" /> Calls {shortHours(h.usedCalls)}</span>
        <span className="row" style={{ gap: 6 }}><span className="dot written" /> Written {shortHours(h.usedWritten)}</span>
        {h.reserved > 0 && <span className="row" style={{ gap: 6 }}><span className="dot reserved" /> Booked {shortHours(h.reserved)}</span>}
        <span>Calls held: <b>{h.callsHeld}</b></span>
        {typeof order.callsRecorded === "number" && <span>Recorded: <b>{order.callsRecorded}</b></span>}
      </div>
    </div>
  );
}

// ---------- Book a call ----------

// Students pick 30 or 60 minutes, then a time. With orderId it's booked
// from that package's hours; otherwise from any package with this mentor
// that has hours left, or as a pay-per-call (Stripe) when none does.
export function BookCallModal({
  open,
  onClose,
  mentorId,
  mentorName,
  mentorPhotoUrl,
  orderId,
  minutesLeft,
  onBooked,
}: {
  open: boolean;
  onClose: () => void;
  mentorId: string;
  mentorName: string;
  mentorPhotoUrl?: string | null;
  orderId?: string;
  minutesLeft?: number; // with orderId: what's left on it
  onBooked?: () => void;
}) {
  const [minutes, setMinutes] = useState<30 | 60>(60);
  const [info, setInfo] = useState<{ packages: { id: string; title: string; left: number }[]; payPerCall: any } | null>(null);
  const [pick, setPick] = useState<string>("");
  const [done, setDone] = useState("");
  const [rules, setRules] = useState(false); // paying for a single call (lib/onsiteRules.ts)
  const first = firstName(mentorName) || "your mentor";

  // Only on opening: booking changes minutesLeft, and "Booked for…" must stay on screen.
  useEffect(() => {
    if (open) setDone("");
  }, [open]);
  useEffect(() => {
    if (!open) return;
    if (orderId && minutesLeft !== undefined && minutesLeft < 60 && minutesLeft >= 30) setMinutes(30);
  }, [open, orderId, minutesLeft]);
  // Without an order, which packages fit and whether pay-per-call is open
  // come with the times themselves (call-slots), loaded once by the Booker.
  const onLoaded = (d: any) => setInfo({ packages: d.packages || [], payPerCall: d.payPerCall || null });

  // Which package pays for it (none = pay per call).
  const fitting = (info?.packages || []).filter((p) => p.left >= minutes);
  const chosen = orderId || (fitting.find((p) => p.id === pick) || fitting[0])?.id || "";
  const payPerCall = !orderId && !chosen;
  const ppc = info?.payPerCall;
  const orderTooShort = orderId && minutesLeft !== undefined && minutesLeft < minutes;

  async function confirm(startIso: string): Promise<string | null | false> {
    if (orderId) {
      const { ok, data } = await postJson(`/api/orders/${orderId}/calls`, { startTime: startIso, minutes });
      if (!ok) return data.error || "Couldn't book the call";
    } else {
      const { ok, data } = await postJson(`/api/mentors/${mentorId}/book-call`, { startTime: startIso, minutes, orderId: chosen || undefined, rules });
      if (!ok) return data.error || "Couldn't book the call";
      if (data.url) {
        window.location.href = data.url; // Stripe Checkout, or the paid package
        return false; // not booked yet
      }
    }
    setDone(startIso);
    onBooked?.();
    return null;
  }

  const canBook = orderId ? !orderTooShort : info !== null && !!(chosen || ppc?.available);
  const using = (left: number) => (
    <span>Uses {minutes} min of your hours · {shortHours(left)} left. No payment needed.</span>
  );

  // Left column of the booker: which hours pay for it, or the price.
  const details = orderId ? (
    orderTooShort ? null : minutesLeft !== undefined ? using(minutesLeft) : <span>Uses {minutes} min of this package&apos;s hours. No payment needed.</span>
  ) : info === null ? null : fitting.length > 1 ? (
    <>
      <label className="stack-sm small">
        <span className="text-secondary">Use the Hours From</span>
        <select className="input" value={chosen} onChange={(e) => setPick(e.target.value)} style={{ marginBottom: 0 }}>
          {fitting.map((p) => <option key={p.id} value={p.id}>{p.title} ({shortHours(p.left)} Left)</option>)}
        </select>
      </label>
      {using(fitting.find((p) => p.id === chosen)?.left ?? fitting[0].left)}
    </>
  ) : fitting.length === 1 ? (
    <span>Uses {minutes} min of your hours from <b>{fitting[0].title}</b> · {shortHours(fitting[0].left)} left. No payment needed.</span>
  ) : ppc?.available ? (
    <>
      <b>Paid on its own: {minutes === 60 ? money(ppc.price60) : money(ppc.price30)}</b>
      <span className="text-secondary small">
        {info.packages.length ? "Not enough hours left on your package for this call, so" : "You don't have a package with " + first + ", so"} this is a pay-per-call ({money(ppc.rateCents)}/hr). Your MentorsMD credit is used first; you pay any rest on the next page, then the call is booked.
      </span>
      <CheckoutRules mentorFirst={first} checked={rules} onChange={setRules} />
    </>
  ) : null;

  // When booking isn't possible, this replaces the calendar.
  const blocked = orderTooShort ? (
    <div className="alert alert-warning">Only {minutesLeft} minutes are left on this package. Pick 30 minutes, or add hours first.</div>
  ) : !orderId && info !== null && !canBook ? (
    <div className="alert alert-warning">
      {ppc ? `Message ${first} or book a free intro call first to unlock booking.` : `${first} can't take paid calls right now.`}
    </div>
  ) : undefined;

  return (
    <Modal open={open} onClose={onClose} label={`Book a call with ${first}`} booker>
      {done ? (
        <div className="stack" style={{ gap: 14 }}>
          <h2 className="modal-title">Book a Call with {first}</h2>
          <div className="alert alert-success">Booked for {fmtDateTime(done)}. You&apos;ll both get an email with a calendar invite.</div>
          <button className="btn" style={{ alignSelf: "flex-start" }} onClick={onClose}>Done</button>
        </div>
      ) : (
        <Booker
          slotsUrl={orderId ? (canBook ? `/api/orders/${orderId}/slots?minutes=${minutes}` : null) : `/api/mentors/${mentorId}/call-slots?minutes=${minutes}`}
          onLoaded={orderId ? undefined : onLoaded}
          mentor={{ id: mentorId, name: mentorName, photoUrl: mentorPhotoUrl }}
          title={payPerCall && ppc?.available ? "Pay-per-Call" : "Package Call"}
          description={`A one-to-one video call with ${first}.`}
          durations={{ options: [30, 60], value: minutes, onChange: (m) => setMinutes(m === 30 ? 30 : 60) }}
          details={details}
          blocked={blocked}
          confirmLocked={payPerCall && !rules ? "Tick the box about keeping all work on MentorsMD first." : undefined}
          confirmLabel={payPerCall ? "Continue to Payment" : "Confirm"}
          onConfirm={confirm}
          onCancel={onClose}
        />
      )}
    </Modal>
  );
}

// ---------- Add hours ----------

export function AddHoursModal({ open, onClose, order, initialHours }: { open: boolean; onClose: () => void; order: any; initialHours?: number }) {
  const [hours, setHours] = useState(1);
  useEffect(() => {
    if (open && initialHours && TOP_UP_HOURS.includes(initialHours)) setHours(initialHours);
  }, [open, initialHours]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [credit, setCredit] = useState(0);
  useEffect(() => {
    if (!open) return;
    fetch("/api/me/credit").then((r) => r.json()).then((d) => setCredit(d.balanceCents || 0)).catch(() => {});
  }, [open]);
  const [plan, setPlan] = useState<Plan>({ services: [], note: "" });
  const [rules, setRules] = useState(false); // lib/onsiteRules.ts
  useBackFromStripe(() => setBusy(false));
  const rate = order.rateCents || 0;
  const price = priceFor(hours * 60, rate);
  // The same split checkout makes (at least 50 cents on the card when credit
  // doesn't cover everything).
  const split = splitCredit(price, credit);
  async function go() {
    setBusy(true);
    setError("");
    const { ok, data } = await postJson(`/api/orders/${order.id}/top-up`, { hours, plan, rules });
    if (ok && data.url) {
      window.location.href = data.url;
      return;
    }
    setBusy(false);
    setError(data.error || "Couldn't start checkout. Please try again.");
  }
  return (
    <Modal open={open} onClose={onClose} label="Add Hours">
      <div className="stack" style={{ gap: 14 }}>
        <h2 className="modal-title">Add Hours</h2>
        <span className="text-secondary">At this package&apos;s rate, {money(rate)} an hour. The hours are added as soon as the payment goes through.</span>
        <div className="seg" role="radiogroup" aria-label="Hours to Add">
          {TOP_UP_HOURS.map((h) => (
            <button key={h} type="button" role="radio" aria-checked={hours === h} className={`seg-opt${hours === h ? " is-on" : ""}`} onClick={() => setHours(h)}>
              {h} Hour{h === 1 ? "" : "s"}
            </button>
          ))}
        </div>
        <div className="alert alert-blue stack-sm small">
          <b>{hoursLabel(hours * 60)} × {money(rate)}/hr = {money(price)}</b>
          {split.creditCents > 0 && <span>Credit applied: {money(split.creditCents)}. {split.chargeCents === 0 ? "Nothing to pay by card." : `You pay ${money(split.chargeCents)} by card.`}</span>}
          <span>Unused hours aren&apos;t refunded if you finish early; mentors aren&apos;t penalized for working efficiently.</span>
        </div>
        <PlanPicker plan={plan} onChange={setPlan} mentorFirst={firstName(order.seller?.name) || "your mentor"} label="What Are These Hours For? (Optional)" had={order.planServices} />
        <CheckoutRules mentorFirst={firstName(order.seller?.name) || "your mentor"} checked={rules} onChange={setRules} />
        {error && <div role="alert" className="alert alert-danger">{error}</div>}
        <div className="row-wrap" style={{ justifyContent: "flex-end" }}>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={busy || !rate || !rules} onClick={go}>{busy ? "Starting…" : `Add ${hours} Hour${hours === 1 ? "" : "s"}`}</button>
        </div>
      </div>
    </Modal>
  );
}

// ---------- Suggest more hours (mentor) ----------

// The mentor suggests the student adds hours: posts a message in the
// package thread and emails the student a link that opens Add hours with
// that number picked (/api/orders/[id]/suggest-hours).
export function SuggestHoursModal({ open, onClose, order, onSent }: { open: boolean; onClose: () => void; order: any; onSent?: () => void }) {
  const [hours, setHours] = useState(2);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [warnings, setWarnings] = useState<SendWarning[] | null>(null);
  const [sent, setSent] = useState(false);
  const student = firstName(order.buyer?.name) || "your student";
  const rate = order.rateCents || 0;
  useEffect(() => {
    if (!open) return;
    setSent(false);
    setError("");
    setWarnings(null);
  }, [open]);

  async function send(ack = false) {
    setBusy(true);
    setError("");
    const { ok, data } = await postJson(`/api/orders/${order.id}/suggest-hours`, { hours, note, acknowledgeWarnings: ack });
    setBusy(false);
    if (ok) {
      setSent(true);
      setNote("");
      setWarnings(null);
      onSent?.();
      return;
    }
    if (data.code === "WARNING") setWarnings(data.warnings || []);
    else setError(data.error || "Couldn't send it. Please try again.");
  }

  return (
    <Modal open={open} onClose={onClose} label="Suggest More Hours">
      {sent ? (
        <div className="stack" style={{ gap: 14 }}>
          <h2 className="modal-title">Sent</h2>
          <span className="text-secondary">We posted it in your messages with {student} and emailed them a button to add {hoursLabel(hours * 60)}. Nothing is charged unless they add them.</span>
          <div className="row-wrap"><button className="btn btn-primary" onClick={onClose}>Done</button></div>
        </div>
      ) : (
        <div className="stack" style={{ gap: 14 }}>
          <h2 className="modal-title">Suggest More Hours</h2>
          <span className="text-secondary">If the work will take longer than the hours left, let {student} know how many more you expect. They can add them in one click, at this package&apos;s rate.</span>
          <div className="seg" role="radiogroup" aria-label="Hours to Suggest">
            {TOP_UP_HOURS.map((h) => (
              <button key={h} type="button" role="radio" aria-checked={hours === h} className={`seg-opt${hours === h ? " is-on" : ""}`} onClick={() => setHours(h)}>
                {h} Hour{h === 1 ? "" : "s"}
              </button>
            ))}
          </div>
          {rate > 0 && <span className="small text-secondary">{hoursLabel(hours * 60)} × {money(rate)}/hr = <b>{money(priceFor(hours * 60, rate))}</b> for {student}</span>}
          <textarea className="input" style={{ marginBottom: 0 }} value={note} maxLength={600} onChange={(e) => setNote(e.target.value)} placeholder="Why, in a sentence (optional). E.g. The secondaries for your top three schools will take about three more hours." aria-label="Note (optional)" />
          {warnings && <SendWarnings warnings={warnings} busy={busy} onEdit={() => setWarnings(null)} onSendAnyway={() => send(true)} />}
          {error && <div role="alert" className="alert alert-danger">{error}</div>}
          <div className="row-wrap" style={{ justifyContent: "flex-end" }}>
            <button className="btn" onClick={onClose}>Cancel</button>
            <button className="btn btn-primary" disabled={busy} onClick={() => send(false)}>{busy ? "Sending…" : `Suggest ${hours} Hour${hours === 1 ? "" : "s"}`}</button>
          </div>
        </div>
      )}
    </Modal>
  );
}

// ---------- The 48-hour decision ----------

export function DecisionBanner({ order, isBuyer, onChanged }: { order: any; isBuyer: boolean; onChanged: () => void }) {
  const { confirm, ask, dialog } = useConfirm();
  const left = hoursToRespond(order);
  if (left === null) return null;
  const can = studentActions(order);
  const mentor = firstName(order.seller?.name) || "Your mentor";
  const timeLeft = left < 1 ? "less than an hour" : `${left} hour${left === 1 ? "" : "s"}`;

  if (!isBuyer) {
    return (
      <div className="alert alert-blue">
        You marked this complete. {firstName(order.buyer?.name) || "The student"} has <b>{timeLeft}</b> to respond; it&apos;s approved automatically after that.
      </div>
    );
  }

  // Each answer is sent from inside its pop-up, so an error shows there.
  const run = (action: string) => async (note: string) => {
    const r = action === "DISPUTE" ? await postJson(`/api/orders/${order.id}/dispute`, { reason: note }) : await postJson(`/api/orders/${order.id}/finish`, { action, note });
    if (!r.ok) return r.data.error || "Something went wrong.";
  };
  async function approve() {
    const ok = await confirm({ title: `Approve ${order.title || order.packageTitle}?`, body: `${mentor} is paid for the hours, including any unused ones.`, confirmLabel: "Approve", run: run("APPROVE") });
    if (ok) onChanged();
  }
  async function request(action: "LAST_CALL" | "LAST_REVISION" | "DISPUTE") {
    const opts =
      action === "LAST_CALL"
        ? { title: "Request One Last Call", body: "Then book the call from this page. It uses the package's hours; if none are left, add hours first.", label: "What would you like to cover in the last call?", confirmLabel: "Request One Last Call" }
        : action === "LAST_REVISION"
          ? { title: "Request One Last Revision", body: `${mentor} makes the changes, then marks the work complete again.`, label: "What Would You Like Changed?", confirmLabel: "Request One Last Revision" }
          : { title: "Open a Dispute", body: "An admin reviews it and decides; the package stays on hold meanwhile.", label: "Describe the Problem", confirmLabel: "Open a Dispute" };
    const note = await ask({ title: opts.title, body: opts.body, reason: { label: opts.label, required: true, requiredMessage: "Add a few words first." }, confirmLabel: opts.confirmLabel, danger: action === "DISPUTE", run: run(action) });
    if (note !== null) onChanged();
  }

  return (
    <div className="card stack decision-banner">
      {dialog}
      <div className="stack-sm">
        <b className="card-title">{mentor} Marked This Package Complete</b>
        <span className="text-secondary">
          You have <b>{timeLeft}</b> to respond. If you don&apos;t, it&apos;s approved automatically.
          {can.lastCall ? " You can ask for one last call or one last revision (once)." : ""} Any unused hours aren&apos;t refunded (mentors aren&apos;t penalized for finishing efficiently). If something isn&apos;t right, open a dispute.
        </span>
      </div>
      <div className="row-wrap">
        <button className="btn btn-primary" onClick={approve}>Approve</button>
        {can.lastCall && <button className="btn" onClick={() => request("LAST_CALL")}>Request One Last Call</button>}
        {can.lastRevision && <button className="btn" onClick={() => request("LAST_REVISION")}>Request One Last Revision</button>}
        <button className="btn btn-danger" onClick={() => request("DISPUTE")}>Open a Dispute</button>
      </div>
    </div>
  );
}

// ---------- Messages + shared files for one package ----------

export function PackageThread({ order, viewerId, height = 360 }: { order: any; viewerId: string; height?: number }) {
  const { messages, sendMessage, loadFailed, reload } = useConversation(order.conversationId || "", order.id);
  const [draft, setDraft] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [warnings, setWarnings] = useState<SendWarning[] | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    bodyRef.current?.scrollTo({ top: bodyRef.current.scrollHeight });
  }, [messages.length]);
  if (!order.conversationId) return null;
  const other = order.buyerId === viewerId ? order.seller : order.buyer;

  async function send(ack = false) {
    if ((!draft.trim() && !file) || sending) return;
    setSending(true);
    setError("");
    try {
      await sendMessage(draft, file || undefined, { acknowledgeWarnings: ack });
      setDraft((now) => stillToSend(now, draft));
      setFile((now) => (now === file ? null : now));
      setWarnings(null);
    } catch (err) {
      // Keep the draft; show warnings to confirm, or the problem.
      if (err instanceof SendError) {
        if (err.data?.code === "WARNING") setWarnings(err.data.warnings || []);
        else setError(err.message);
      }
    }
    setSending(false);
  }

  return (
    <div className="stack" style={{ gap: 10 }}>
      <div className="between">
        <b>Messages with {other?.name}</b>
        <Link href={`/messages/${order.conversationId}`} className="link small nowrap">All Messages</Link>
      </div>
      <div ref={bodyRef} className="msg-thread ph-no-capture" style={{ maxHeight: height, overflowY: "auto" }}>
        {messages.length === 0 && (loadFailed
          ? <p className="text-muted">Couldn&apos;t load your messages. <button type="button" className="link-btn link" onClick={reload}>Try Again</button></p>
          : <p className="text-muted">No messages on this package yet. Messages and files you send here stay with it.</p>)}
        {messages.map((m: any) => (
          <div key={m.id} className={`msg-bubble ${m.senderId === viewerId ? "msg-mine" : "msg-theirs"}`}>
            {m.sender?.role === "ADMIN" && <div style={{ marginBottom: 4 }}><StaffBadge /></div>}
            <MessageText text={m.body} />
            {m.attachmentUrl && (
              <div style={{ marginTop: m.body ? 6 : 0 }}>
                <a href={`/api/files/message/${m.id}`} target="_blank" rel="noopener noreferrer" style={{ textDecoration: "underline", fontSize: 13 }}>📎 {m.attachmentName || "Attachment"}</a>
              </div>
            )}
          </div>
        ))}
      </div>
      {file && <div className="between text-muted small">📎 {file.name}<button onClick={() => setFile(null)} className="btn btn-sm">Remove</button></div>}
      {warnings && <SendWarnings warnings={warnings} busy={sending} onEdit={() => setWarnings(null)} onSendAnyway={() => send(true)} />}
      {error && <div role="alert" className="alert alert-danger">{error}</div>}
      <div className="row">
        <input type="file" ref={fileRef} style={{ display: "none" }} accept=".pdf,.doc,.docx" onChange={(e) => { setFile(e.target.files?.[0] || null); e.target.value = ""; /* so the same file can be picked again */ }} />
        <button onClick={() => fileRef.current?.click()} className="btn btn-ghost pkg-attach" aria-label="Share a file (PDF or Word, up to 10 MB)" title="Share a file (PDF or Word, up to 10 MB)">📎</button>
        <textarea
          className="input grow"
          rows={1}
          style={{ marginBottom: 0, minHeight: 46, resize: "none" }}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
          placeholder="Write a message…"
          aria-label="Message"
        />
        <button onClick={() => send()} disabled={sending} className="btn btn-primary">Send</button>
      </div>
    </div>
  );
}

export function SharedFiles({ files, viewerId, workEntries }: { files: any[]; viewerId: string; workEntries?: any[] }) {
  // Message attachments, plus files the mentor attached to logged work
  // (the hours log), newest first.
  const rows = [
    ...(files || []).map((f) => ({ key: `m-${f.id}`, href: `/api/files/message/${f.id}`, name: f.attachmentName || "File", mine: f.senderId === viewerId, at: f.createdAt })),
    ...(workEntries || [])
      .filter((e) => e.fileUrl && !e.voidedAt)
      .map((e) => ({ key: `h-${e.id}`, href: `/api/files/hours/${e.id}`, name: e.fileName || "File", mine: e.loggedById === viewerId, at: e.createdAt })),
  ].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
  if (!rows.length) return <span className="text-muted small">No files shared yet. Attach a PDF or Word file to a message on this package.</span>;
  return (
    <div className="stack-sm">
      {rows.map((f) => (
        <a key={f.key} href={f.href} target="_blank" rel="noopener noreferrer" className="between small link-row">
          <span className="row" style={{ gap: 8, minWidth: 0 }}><Icon d={ICONS.doc} size={16} /><span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.name}</span></span>
          <span className="text-muted nowrap">{f.mine ? "You" : "Them"} · {fmtDay(f.at)}</span>
        </a>
      ))}
    </div>
  );
}

// ---------- Hours log ----------

export function HoursLog({ entries }: { entries: any[] }) {
  const list = entries || [];
  if (!list.length) return <span className="text-muted small">Nothing logged yet. Held calls are added automatically; your mentor logs written work here.</span>;
  return (
    <div className="stack-sm">
      {list.map((e) => (
        <div key={e.id} className="list-row" style={{ alignItems: "flex-start", opacity: e.voidedAt ? 0.55 : 1 }}>
          <span className={`badge ${e.type === "CALL" ? "badge-brand" : "badge-blue"}`}>{e.type === "CALL" ? "Call" : "Written"}</span>
          <div className="grow stack-sm" style={{ gap: 2 }}>
            <span className="small"><b>{e.minutes} min</b> · {fmtDay(e.workDate)}{e.loggedBy?.name ? ` · logged by ${e.loggedBy.name}` : e.type === "CALL" ? " · added automatically" : ""}</span>
            {e.note && <span className="text-secondary small" style={{ whiteSpace: "pre-wrap" }}>{e.note}</span>}
            {e.fileUrl && <a className="link small" href={`/api/files/hours/${e.id}`} target="_blank" rel="noopener noreferrer">📎 {e.fileName || "File"}</a>}
            {e.voidedAt && <span className="text-muted small">Taken back (doesn&apos;t count)</span>}
          </div>
        </div>
      ))}
    </div>
  );
}

// ---------- Mentor: log written work ----------

export function LogWrittenWork({ order, onLogged }: { order: any; onLogged: () => void }) {
  // Today where the mentor is (the UTC day is already tomorrow on a US evening).
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const [minutes, setMinutes] = useState<30 | 60>(60);
  const [day, setDay] = useState(today);
  const [note, setNote] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const left = hoursSummary(order).left;

  async function save() {
    setBusy(true);
    setError("");
    try {
      let up: { path: string; name: string } | null = null;
      if (file) up = await uploadFile("/api/upload", file, { orderId: order.id });
      const { ok, data } = await postJson(`/api/orders/${order.id}/hours`, { minutes, workDate: day, note, fileUrl: up?.path, fileName: up?.name });
      if (!ok) throw new Error(data.error || "Couldn't log it");
      setNote("");
      setFile(null);
      onLogged();
    } catch (e: any) {
      setError(e.message || "Couldn't log it");
    }
    setBusy(false);
  }

  if (left < 30) return <span className="text-muted small">No hours left to log. The student can add hours.</span>;
  return (
    <div className="stack-sm">
      <div className="seg">
        {([30, 60] as const).map((m) => (
          <button key={m} type="button" aria-pressed={minutes === m} disabled={m > left} className="seg-opt" onClick={() => setMinutes(m)}>
            {m} min
          </button>
        ))}
        <input type="date" className="input" style={{ marginBottom: 0, width: "auto" }} value={day} max={today} onChange={(e) => setDay(e.target.value)} aria-label="Day the work was done" />
      </div>
      <textarea className="input" style={{ marginBottom: 0 }} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What you worked on, e.g. Commented on the second draft of the personal statement." aria-label="Note" />
      <div className="row-wrap">
        <input type="file" ref={fileRef} style={{ display: "none" }} accept=".pdf,.doc,.docx" onChange={(e) => { setFile(e.target.files?.[0] || null); e.target.value = ""; }} />
        <button className="btn btn-sm btn-ghost" onClick={() => fileRef.current?.click()}>📎 {file ? file.name : "Attach a File (Optional)"}</button>
        <button className="btn btn-sm btn-primary" disabled={busy || note.trim().length < 3 || minutes > left} onClick={save}>{busy ? "Saving…" : `Log ${minutes} Minutes`}</button>
      </div>
      {error && <div role="alert" className="alert alert-danger">{error}</div>}
      <span className="text-muted small">{shortHours(left)} left to log (booked calls count as used). The student gets an email.</span>
    </div>
  );
}

// "Report a problem" while the package is in progress: opens a dispute
// (the only route for problems; an admin decides), in a pop-up.
export function ReportProblem({ orderId, onChanged }: { orderId: string; onChanged: () => void }) {
  const { ask, dialog } = useConfirm();
  async function open() {
    const reason = await ask({
      title: "Report a Problem",
      body: "An admin reviews it and decides; the package is on hold meanwhile.",
      reason: { label: "Describe the Problem", required: true, requiredMessage: "Describe the problem first." },
      confirmLabel: "Open a Dispute",
      danger: true,
      run: async (text) => {
        const r = await postJson(`/api/orders/${orderId}/dispute`, { reason: text });
        if (!r.ok) return r.data.error || "Something went wrong.";
      },
    });
    if (reason !== null) onChanged();
  }
  return (
    <>
      {dialog}
      <button className="btn btn-ghost btn-sm btn-flush" style={{ color: "var(--muted)", alignSelf: "flex-start" }} onClick={open}>Report a Problem</button>
    </>
  );
}
