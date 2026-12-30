"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Icon, ICONS } from "@/components/ui";
import { Booker } from "@/components/Booker";
import { useConfirm } from "@/components/ConfirmDialog";
import { firstName, fmtTime } from "@/lib/format";
import { postJson } from "@/lib/postJson";
import {
  BookingLike,
  CANCEL_CUTOFF_HOURS,
  JOIN_OPENS_MINUTES_BEFORE,
  callHeld,
  canCancelOnline,
  LATE_REASON_MAX,
  LATE_REASON_MIN,
  canChangeOnline,
  fmtDateTime,
  isLateChange,
  joinState,
} from "@/lib/calls";
import { NEEDS_ADMIN, outcomeLabel } from "@/lib/callOutcomes";

// Re-render every 30s so the Join button switches on at the right time.
function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

async function callApi(orderId: string, method: "POST" | "PATCH" | "DELETE", body: any): Promise<string | null> {
  const { ok, data } = await postJson(`/api/orders/${orderId}/calls`, body, method);
  return ok ? null : data.error || "Something went wrong";
}

// Moving a package call. With less than 24 hours to go (or when a mentor picks
// a new time that soon, which the server says) it needs a reason,
// which is sent to the other person as a message (and quoted in the
// "Call moved" email). A message warning (e.g. off-site contact) is shown
// once; picking the time again sends it anyway, like the message box.
export function useMoveCall(orderId: string, bookingId: string, late: boolean, onMoved: () => void) {
  const [reason, setReason] = useState("");
  const [ack, setAck] = useState(false);
  const [asked, setAsked] = useState(false);
  const reasonOk = !late || reason.trim().length >= LATE_REASON_MIN;
  async function move(startIso: string): Promise<string | null> {
    if (!reasonOk) return `Please explain why you need to move the call (at least ${LATE_REASON_MIN} characters).`;
    const { ok, data: d } = await postJson(`/api/orders/${orderId}/calls`, { bookingId, startTime: startIso, ...(late || asked ? { reason: reason.trim(), acknowledgeWarnings: ack } : {}) }, "PATCH");
    if (ok) {
      setReason("");
      setAck(false);
      onMoved();
      return null;
    }
    if (d.code === "REASON_REQUIRED") setAsked(true);
    if (d.code === "WARNING" && Array.isArray(d.warnings)) {
      setAck(true);
      return `${d.warnings.map((w: any) => w.text).join(" ")} Pick the time again to send it anyway.`;
    }
    return d.error || "Couldn't move the call.";
  }
  return { reason, setReason, reasonOk, needsReason: late || asked, move };
}

// The reason box shown above the time picker for a late move.
export function LateReasonField({ otherFirst, reason, setReason }: { otherFirst: string; reason: string; setReason: (v: string) => void }) {
  const left = LATE_REASON_MIN - reason.trim().length;
  return (
    <label className="field" style={{ marginBottom: 0 }}>
      <span className="field-label">Why do you need to move it?</span>
      <span className="text-secondary small">
        With less than {CANCEL_CUTOFF_HOURS} hours to go, moving it needs a short explanation. It&apos;s sent to {otherFirst} as a message with the new time.
      </span>
      <textarea
        className="input"
        rows={3}
        maxLength={LATE_REASON_MAX}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        placeholder="e.g. My clinical shift was moved to that afternoon."
      />
      {left > 0 && <span className="text-muted small">{left} more character{left === 1 ? "" : "s"} needed</span>}
    </label>
  );
}

// Who joined a call and when (from Daily). Shown on the order page and to admins.
export function Attendance({ booking, order }: { booking: any; order: any }) {
  const rows: any[] = booking.attendance || [];
  if (!rows.length) return <span className="text-muted small">No one joined through MentorsMD.</span>;
  const who = (a: any) =>
    a.userId === order.buyerId ? `${order.buyer?.name || "Student"} (student)` : a.userId === order.sellerId ? `${order.seller?.name || "Mentor"} (mentor)` : a.name || "Guest";
  return (
    <ul className="small text-secondary" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.7 }}>
      {rows.map((a) => (
        <li key={a.id}>
          {who(a)}: joined {fmtTime(a.joinedAt)}
          {a.leftAt ? `, left ${fmtTime(a.leftAt)}` : ""}
          {a.durationSec ? ` (${Math.max(1, Math.round(a.durationSec / 60))} min)` : ""}
        </li>
      ))}
    </ul>
  );
}

// Recordings of a call, with a "Watch recording" button that fetches a
// short-lived link from Daily. Admins by default; mentors on their own
// hours packages pass watchUrl (/api/orders/[id]/recordings/[recId]).
export function Recordings({ booking, watchUrl }: { booking: any; watchUrl?: (recordingId: string) => string }) {
  const [busy, setBusy] = useState<string | null>(null);
  const { notify, dialog } = useConfirm();
  const recs: any[] = booking.recordings || [];
  if (!recs.length) return <span className="text-muted small">No recording.</span>;
  async function watch(id: string) {
    const tab = window.open("", "_blank");
    setBusy(id);
    const { ok, data: d } = await postJson(watchUrl ? watchUrl(id) : `/api/admin/recordings/${id}`);
    setBusy(null);
    if (ok && d.url) {
      if (tab) tab.location.href = d.url;
      else window.location.href = d.url;
    } else {
      tab?.close();
      notify("Couldn't open the recording", d.error || "Please try again in a moment.");
    }
  }
  return (
    <div className="row-wrap">
      {dialog}
      {recs.map((r, i) =>
        r.deletedAt ? (
          <span key={r.id} className="badge">Recording {i + 1} Deleted</span>
        ) : r.status === "ready" ? (
          <button key={r.id} className="btn btn-sm" disabled={busy === r.id} onClick={() => watch(r.id)}>
            <Icon d={ICONS.video} size={16} /> Watch Recording{recs.length > 1 ? ` ${i + 1}` : ""}
            {r.durationSec ? ` (${Math.max(1, Math.round(r.durationSec / 60))} min)` : ""}
          </button>
        ) : (
          <span key={r.id} className="badge">{r.status === "error" ? "Recording Failed" : "Recording Processing"}</span>
        )
      )}
    </div>
  );
}

export function CallRow({
  booking,
  order,
  canManage,
  isSeller,
  isAdmin,
  blocked,
  onChanged,
}: {
  booking: BookingLike & any;
  order: any;
  canManage: boolean;
  isSeller: boolean;
  isAdmin: boolean;
  // One of them blocked the other: the call can be cancelled any time.
  blocked?: boolean;
  onChanged?: () => void;
}) {
  const now = useNow();
  const state = joinState(booking, now);
  // After a block it can only be cancelled, until it starts.
  const changeable = !blocked && canChangeOnline(booking, now);
  const late = !blocked && isLateChange(booking, now);
  const [moving, setMoving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [custom, setCustom] = useState("");
  const [err, setErr] = useState("");
  const studentFirst = firstName(order.buyer?.name) || "the student";
  const otherFirst = isSeller ? studentFirst : firstName(order.seller?.name) || "your mentor";
  const mover = useMoveCall(order.id, booking.id, late, () => {
    setMoving(false);
    onChanged?.();
  });
  // In-page pop-up instead of the browser's confirm box.
  const { confirm, dialog } = useConfirm();

  async function cancel() {
    if (!(await confirm({ title: "Cancel This Call?", body: "You'll both get an email, and the call goes back to unbooked.", confirmLabel: "Cancel the Call", cancelLabel: "Keep It", danger: true }))) return;
    setBusy(true);
    setErr("");
    const e = await callApi(order.id, "DELETE", { bookingId: booking.id });
    setBusy(false);
    if (e) setErr(e);
    else onChanged?.();
  }

  const move = mover.move;
  async function moveToCustom() {
    setBusy(true);
    setErr("");
    const e = await move(new Date(custom).toISOString());
    setBusy(false);
    if (e) setErr(e);
  }

  return (
    <div className="stack-sm">
      {dialog}
      <div className="call-row">
        <Icon d={ICONS.video} />
        <div className="stack-sm grow" style={{ gap: 2 }}>
          <b>{fmtDateTime(booking.startTime)} to {fmtTime(booking.endTime)}</b>
          <span className="text-muted">
            {state === "early" && `Join opens ${JOIN_OPENS_MINUTES_BEFORE} minutes before the start`}
            {state === "open" && "Your call is open. Join now."}
            {state === "ended" && "This call has ended"}
          </span>
        </div>
        {state !== "ended" && (
          <div className="row-wrap" style={{ gap: 8 }}>
            {canManage && (
              <Link className={`btn btn-sm ${state === "open" ? "btn-primary" : ""}`} href={`/calls/${booking.id}`}>
                {state === "open" ? "Join" : "Call Page"}
              </Link>
            )}
            {canManage && (changeable || late) && !order.disputed && (
              <button className="btn btn-sm" onClick={() => setMoving((m) => !m)} aria-expanded={moving}>Reschedule</button>
            )}
            {(canCancelOnline({ ...booking, blocked }, now) && canManage) || isAdmin ? (
              <button className="btn btn-sm btn-danger" disabled={busy} onClick={cancel}>Cancel</button>
            ) : null}
          </div>
        )}
        {late && canManage && !order.disputed && (
          <span className="text-muted" style={{ flexBasis: "100%" }}>
            Less than {CANCEL_CUTOFF_HOURS} hours to go: the call can&apos;t be cancelled on the site, and moving it needs a short reason that&apos;s sent to {otherFirst}. Contact us if something comes up.
          </span>
        )}
      </div>
      {err && <div role="alert" className="alert alert-danger">{err}</div>}
      {moving && !blocked && (
        <div className="stack">
          {mover.needsReason && <LateReasonField otherFirst={otherFirst} reason={mover.reason} setReason={mover.setReason} />}
          <Booker
            framed
            slotsUrl={`/api/orders/${order.id}/slots?exclude=${encodeURIComponent(booking.id)}`}
            mentor={isSeller ? { id: order.buyerId, name: order.buyer?.name || "Student", photoUrl: order.buyer?.photoUrl } : { id: order.sellerId, name: order.seller?.name || "Your mentor", photoUrl: order.seller?.photoUrl }}
            title="Reschedule the Call"
            description={<>Now: {fmtDateTime(booking.startTime)}. Pick a new time; you&apos;ll both get an email with the updated calendar invite.</>}
            confirmLabel="Move Here"
            onConfirm={move}
            onCancel={() => setMoving(false)}
            noHoursTitle={isSeller ? "You haven't set your call hours yet" : undefined}
            emptyHint={
              isSeller ? (
                <>Add them in <Link href="/dashboard/availability#call-hours" className="link">Availability</Link>, or enter a time you agreed below.</>
              ) : (
                "Message them to agree a time, and they can add it here."
              )
            }
          />
          {isSeller && (
            <div className="stack-sm">
              <span className="text-secondary small">Or enter another time you agreed with {studentFirst}:</span>
              <div className="row-wrap">
                <input type="datetime-local" className="input time-input" value={custom} onChange={(e) => setCustom(e.target.value)} aria-label="New call date and time" />
                <button className="btn btn-soft btn-sm" disabled={busy || !custom || !mover.reasonOk} onClick={moveToCustom}>
                  {busy ? "Moving…" : "Move to This Time"}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// What happened at a past call, in plain words (lib/callOutcomes.ts).
export function PastCallOutcome({ booking, order, viewer }: { booking: any; order: any; viewer: "student" | "mentor" | "admin" }) {
  if (!booking.outcome) {
    // Old calls (before outcomes existed) just count as done.
    if (callHeld(booking)) return null;
    return <span className="small text-secondary">Checking who joined. This usually takes under an hour after the call.</span>;
  }
  const tone = booking.outcome === "HELD" ? "badge-success" : NEEDS_ADMIN.includes(booking.outcome) ? "badge-warning" : "";
  return (
    <div className="stack-sm" style={{ gap: 4 }}>
      <span className={`badge ${tone}`} style={{ alignSelf: "flex-start", whiteSpace: "normal" }}>{outcomeLabel(booking.outcome, viewer)}</span>
      {booking.outcome === "STUDENT_NO_SHOW" && viewer === "mentor" && order.conversationId && (
        <span className="small text-secondary">
          Please <Link href={`/messages/${order.conversationId}`} className="link">Message {firstName(order.buyer?.name) || "The Student"}</Link> so there&apos;s a record.
        </span>
      )}
    </div>
  );
}
