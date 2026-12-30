"use client";

import { JoinCountdown } from "@/components/Moments";
import { MOMENTS } from "@/lib/moments";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { Alert, Icon, ICONS, LoadingBlock, PageHeader } from "@/components/ui";
import { fmtTime } from "@/lib/format";
import { postJson } from "@/lib/postJson";
import { StudentCard } from "@/components/StudentCard";
import { useConfirm } from "@/components/ConfirmDialog";
import { JOIN_CLOSES_MINUTES_AFTER, JOIN_OPENS_MINUTES_BEFORE, RECORDING_NOTICE, canCancelOnline, joinState } from "@/lib/calls";

// The pre-join screen: what the call is, who it's with, the recording
// notice, then "Join call", which opens the private video room with the
// person's own meeting token.
export default function CallPage() {
  const params = useParams();
  const id = params.id as string;
  const [call, setCall] = useState<any>(null);
  const [error, setError] = useState("");
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const { confirm, dialog } = useConfirm();

  useEffect(() => {
    fetch(`/api/calls/${id}`)
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) setError(d.error || "Call not found");
        else setCall(d.call);
      })
      .catch(() => setError("Couldn't load this call"));
    const t = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(t);
  }, [id]);

  if (error) return <div className="page-narrow"><Alert tone="danger">{error}</Alert></div>;
  if (!call) return <div className="page-narrow"><LoadingBlock lines={4} /></div>;

  const state = joinState(call, now);
  const start = new Date(call.startTime);
  const end = new Date(call.endTime);
  const cancelled = call.status === "CANCELLED";
  const inactive = !["IN_ESCROW", "COMPLETED"].includes(call.orderStatus);

  async function join() {
    setJoining(true);
    setJoinError("");
    const { ok, data: d } = await postJson(`/api/calls/${id}/join`);
    if (ok && d.url) {
      window.location.href = d.url;
      return;
    }
    setJoining(false);
    setJoinError(d.error || "Couldn't open the call");
  }

  // Free intro calls: either person can cancel until 24 hours before. After a block, any call until it starts.
  const intro = call.kind === "INTRO";
  async function cancelThis() {
    if (!(await confirm({ title: `Cancel ${intro ? "This Intro Call" : "This Call"} with ${call.otherName}?`, body: intro ? "You'll both get an email." : "You'll both get an email, and the hours go back to the package.", confirmLabel: "Cancel the Call", cancelLabel: "Keep It", danger: true }))) return;
    setCancelling(true);
    setJoinError("");
    const { ok, data: d } = intro
      ? await postJson(`/api/intro-calls/${id}`, undefined, "DELETE")
      : await postJson(`/api/orders/${call.orderId}/calls`, { bookingId: id }, "DELETE");
    setCancelling(false);
    if (ok) setCall({ ...call, status: "CANCELLED" });
    else setJoinError(d.error || "Couldn't cancel the call");
  }

  return (
    <div className="page-narrow">
      {dialog}
      <PageHeader
        back={{ href: call.backHref || `/orders/${call.orderId}`, label: String(call.backLabel || "Back to the Package").replace(/^←\s*/, "") }}
        eyebrow="Video Call"
        title={`Call with ${call.otherName}`}
        lede={call.title}
      />
      <div className="card-narrow stack" style={{ maxWidth: 560 }}>
        <div className="call-row">
          <Icon d={ICONS.calendar} />
          <div className="stack-sm" style={{ gap: 2 }}>
            <b>{start.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}</b>
            <span className="text-secondary">
              {fmtTime(start)} to {fmtTime(end, { zone: true })}
            </span>
          </div>
        </div>

        {cancelled ? (
          <div className="alert alert-warning">This call was cancelled. {call.blocked ? "" : intro ? "A new intro call can be booked from the mentor's profile." : "A new time can be booked from the order page."}</div>
        ) : inactive ? (
          <div className="alert">This order is no longer active.</div>
        ) : !call.canJoin ? (
          <div className="alert">Only the student and mentor on this call can join.</div>
        ) : state === "ended" ? (
          <div className="alert">This call has ended. The room closes {JOIN_CLOSES_MINUTES_AFTER} minutes after the scheduled end.</div>
        ) : (
          <>
            <div className="alert alert-blue stack-sm">
              <b>Before You Join</b>
              <span>Use a quiet spot with good internet. Your browser will ask to use your camera and microphone; choose Allow.</span>
              <span>{RECORDING_NOTICE}</span>
            </div>
            {joinError && <Alert tone="danger">{joinError}</Alert>}
            <JoinCountdown opensAt={new Date(start.getTime() - JOIN_OPENS_MINUTES_BEFORE * 60_000)} now={now} />
            <button className={`btn btn-primary btn-lg btn-block${MOMENTS.joinCountdown && state === "open" && !joining ? " mm-join-live" : ""}`} disabled={state !== "open" || joining} onClick={join}>
              <Icon d={ICONS.video} size={18} /> {joining ? "Opening…" : state === "open" ? "Join Call" : `Join Opens ${JOIN_OPENS_MINUTES_BEFORE} Minutes Before the Start`}
            </button>
            <span className="text-muted" style={{ textAlign: "center" }}>By joining, you accept the recording notice above.</span>
            {(intro || call.blocked) && canCancelOnline(call, now) && (
              <button className="btn btn-ghost btn-sm" style={{ alignSelf: "center", color: "var(--muted)" }} disabled={cancelling} onClick={cancelThis}>
                {cancelling ? "Cancelling…" : intro ? "Cancel This Intro Call" : "Cancel This Call"}
              </button>
            )}
          </>
        )}
      </div>
      {/* The mentor sees the student's "About you" before the call. */}
      {call.studentId && !cancelled && (
        <div style={{ maxWidth: 560, marginTop: 16 }}>
          <StudentCard studentId={call.studentId} title="Before the Call" />
        </div>
      )}
    </div>
  );
}
