"use client";

// One hours package (redesign Oct 2026, docs/redesign-2026-10.md sections
// 4, 5 and 8). The student's package page: the 48-hour decision banner,
// hours meter, booking calls from the hours, "Running low? Add hours", the
// package's messages and shared files, and the hours log. The mentor's
// package workspace: totals (hours used / left, calls held, earned so far),
// log written work, recordings of their calls, messages and files, and
// "Mark work complete".
import { PlanCard } from "@/components/notebook/PlanPicker";
import { useEffect, useState } from "react";
import { clearDraft, useFormDraft } from "@/lib/formDraft";
import { useDisputeThread } from "@/lib/hooks/useDisputeThread";
import { stillToSend } from "@/lib/hooks/useConversation";
import { Attendance, CallRow, PastCallOutcome, Recordings } from "@/components/Calls";
import { AddHoursModal, BookCallModal, DecisionBanner, HoursLog, HoursMeter, LogWrittenWork, showLowHours, PackageThread, SuggestHoursModal, ReportProblem, SharedFiles, postJson } from "@/components/Packages";
import { Collapsible, LoadingBlock, MinorBadge, PageHeader, PersonAvatar, StaffBadge, StatusBadge } from "@/components/ui";
import { ReportDialog } from "@/components/Safety";
import { StudentCard } from "@/components/StudentCard";
import { JustPaidMoment } from "@/components/Moments";
import { hoursSummary, shortHours, LOW_HOURS_MINUTES } from "@/lib/hours";
import { finishPhase, markCompleteBlocker } from "@/lib/finishing";
import { KIND_LABEL, hoursLabel, priceFor } from "@/lib/pricing";
import { FORMATS, labelFor, money } from "@/lib/options";
import { PLATFORM_FEE_PERCENT, mentorShare } from "@/lib/fee";
import { fmtDateTime as fmtWhen, fmtDay, firstName as first } from "@/lib/format";
import { RECORDING_NOTICE, joinState } from "@/lib/calls";
import { PAYOUT_STATUS_LABEL, nextPayoutDay, payoutDayLabel, periodLabel } from "@/lib/payoutRules";
import { useConfirm } from "@/components/ConfirmDialog";

const ADMIN_PHASE: Record<string, string> = {
  PAYING: "Awaiting payment",
  WORKING: "Active",
  AWAITING_STUDENT: "Marked complete, waiting on the student",
  DISPUTED: "Disputed (hours held from payout)",
  APPROVED: "Approved",
  CLOSED: "Closed",
};

const Avatar = ({ person, size = 44 }: { person: any; size?: number }) => <PersonAvatar person={person} size={size} />;

export function HoursPackage({ order, viewer, reload }: { order: any; viewer: any; reload: () => void }) {
  const isBuyer = viewer.id === order.buyerId;
  const isSeller = viewer.id === order.sellerId;
  const isAdmin = viewer.role === "ADMIN";
  const other = isSeller ? order.buyer : order.seller;
  const phase = finishPhase(order);
  const h = hoursSummary(order);
  const now = new Date();
  // A call stays here until its room closes, so someone who dropped out can get back in.
  const upcoming = (order.callBookings || []).filter((b: any) => b.status === "BOOKED" && joinState(b) !== "ended");
  const past = (order.callBookings || []).filter((b: any) => b.status !== "CANCELLED" && joinState(b) === "ended");
  const title = order.packageTitle || order.gig?.title;

  const [flash, setFlash] = useState<"" | "paid" | "hours" | "topup-cancelled">("");
  const { confirm, dialog } = useConfirm();
  const [booking, setBooking] = useState(false);
  const [adding, setAdding] = useState(false);
  const [addPreset, setAddPreset] = useState<number | undefined>(undefined);
  const [suggesting, setSuggesting] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [slowPayment, setSlowPayment] = useState(false);
  // Blocked either way: upcoming calls can be cancelled any time.
  const [blocked, setBlocked] = useState(false);
  const otherId = isSeller ? order.buyerId : isBuyer ? order.sellerId : "";
  useEffect(() => {
    if (!otherId) return;
    fetch(`/api/blocks?userId=${encodeURIComponent(otherId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setBlocked(!!(d.iBlocked || d.theyBlocked)))
      .catch(() => {});
  }, [otherId]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reviewRating, setReviewRating] = useState(0);
  const [reviewComment, setReviewComment] = useState("");
  const [reviewError, setReviewError] = useState("");
  const [disputeDraft, setDisputeDraft] = useState("");
  useFormDraft(`review-${order.id}`, { rating: reviewRating, comment: reviewComment }, (v) => { setReviewRating(v.rating); setReviewComment(v.comment); }, (v) => !v.rating && !v.comment.trim());
  useFormDraft<string>(`dispute-${order.id}`, disputeDraft, setDisputeDraft, (v) => !v.trim());
  const [disputeSending, setDisputeSending] = useState(false);
  const [disputeError, setDisputeError] = useState("");
  const { messages: disputeMessages, sendMessage: sendDisputeMessage, loadFailed: disputeFailed, reload: reloadDispute } = useDisputeThread(order.disputed ? order.id : "");
  async function replyToDispute() {
    if (!disputeDraft.trim() || disputeSending) return;
    setDisputeSending(true);
    const err = await sendDisputeMessage(disputeDraft);
    setDisputeSending(false);
    setDisputeError(err || "");
    if (!err) setDisputeDraft((now) => stillToSend(now, disputeDraft));
  }

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    setFlash(q.get("success") === "true" ? "paid" : q.get("hours_added") ? "hours" : q.get("topup") === "cancelled" ? "topup-cancelled" : "");
    // From the "Mentor suggests more hours" email: open Add hours with that number picked.
    const preset = Number(q.get("add_hours"));
    if (preset && isBuyer && finishPhase(order) === "WORKING") {
      setAddPreset(preset);
      setAdding(true);
    }
  }, []);
  // Links to /orders/[id]#messages: the page loads its data first, so the
  // browser's own jump missed the section. Scroll there once it's drawn.
  useEffect(() => {
    if (window.location.hash !== "#messages") return;
    const t = setTimeout(() => document.getElementById("messages")?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
    return () => clearTimeout(t);
  }, []);

  // Waiting for Stripe's confirmation: keep checking every few seconds
  // (for up to 2 minutes) until the webhook has marked it paid. If it's
  // slow, a few times ask the server to check the Stripe page itself.
  useEffect(() => {
    if (order.status !== "PENDING_PAYMENT" || flash !== "paid") return;
    const sessionId = new URLSearchParams(window.location.search).get("session_id") || "";
    let tries = 0;
    const t = setInterval(async () => {
      tries++;
      if (tries >= 40) {
        clearInterval(t);
        setSlowPayment(true);
      }
      if (sessionId && [2, 5, 10, 20, 40].includes(tries)) await postJson(`/api/orders/${order.id}/confirm-payment`, { sessionId }).catch(() => null);
      reload();
    }, 3000);
    return () => clearInterval(t);
  }, [order.status, order.id, flash, reload]);

  const canBook = isBuyer && phase === "WORKING" && h.left >= 30;
  const blocker = markCompleteBlocker({ ...order, upcomingCalls: upcoming.filter((b: any) => new Date(b.endTime) > now).length });
  // The mentor's share, worked out exactly as payouts do (lib/fee.ts).
  const earnedCents = mentorShare(priceFor(h.used, order.rateCents || 0));
  const unusedCents = mentorShare(priceFor(h.left, order.rateCents || 0));
  const audience = isSeller ? "mentor" : isAdmin && !isBuyer ? "admin" : "student";
  // Pay-per-call: the call is booked a moment after the payment, so just
  // after paying, look again for 30 seconds before saying the time was taken.
  const noCallYet = order.kind === "PAY_PER_CALL" && !!order.requestedCallStart && !(order.callBookings || []).some((b: any) => b.status === "BOOKED");
  const [doneWaiting, setDoneWaiting] = useState(false);
  const bookingNow = noCallYet && order.status === "IN_ESCROW" && !doneWaiting && !!order.paidAt && now.getTime() - new Date(order.paidAt).getTime() < 60_000;
  const takenSlot = noCallYet && !bookingNow;
  useEffect(() => {
    if (!bookingNow) return;
    const poll = setInterval(reload, 3000);
    const stop = setTimeout(() => setDoneWaiting(true), 30_000);
    return () => { clearInterval(poll); clearTimeout(stop); };
  }, [bookingNow, reload]);

  async function markComplete() {
    const ok = await confirm({ title: `Mark ${title} Complete?`, body: `${first(order.buyer?.name) || "The student"} then has 48 hours to approve it or ask for one last call or revision.`, confirmLabel: "Mark Complete" });
    if (!ok) return;
    setBusy(true);
    setError("");
    const r = await postJson(`/api/orders/${order.id}/finish`, { action: "MARK_COMPLETE" });
    setBusy(false);
    if (!r.ok) setError(r.data.error || "Something went wrong.");
    else reload();
  }

  async function review() {
    setBusy(true);
    setReviewError("");
    const r = await postJson(`/api/orders/${order.id}/review`, { rating: reviewRating, comment: reviewComment || undefined });
    setBusy(false);
    if (!r.ok) return setReviewError(r.data.error || "Couldn't save your review.");
    clearDraft(`review-${order.id}`);
    reload();
  }

  return (
    <div className="page-mid">
      {dialog}
      <PageHeader
        back={isSeller ? { href: "/dashboard/students", label: "Students & Packages" } : isAdmin && !isBuyer ? { href: "/admin/orders", label: "Orders & Payouts" } : { href: "/orders", label: "My Packages" }}
        eyebrow={`${KIND_LABEL[order.kind] || "Package"} · with ${isSeller ? order.buyer?.name : order.seller?.name}`}
        title={title}
        lede={
          <span className="row-wrap">
            <StatusBadge order={order} audience={audience} />
            {isSeller && <MinorBadge person={order.buyer} />}
          </span>
        }
        actions={canBook ? <button className="btn btn-primary" onClick={() => setBooking(true)}>Book a Call</button> : undefined}
      />

      <div className="order-grid">
        <div className="stack-lg" style={{ gap: 20 }}>
          {flash === "paid" && order.status === "IN_ESCROW" && (
            <JustPaidMoment>
              <div className="alert alert-success">
                {order.creditAppliedCents > 0 && order.creditAppliedCents >= order.amount ? "Paid with your MentorsMD credit." : "Payment received."} {order.kind === "PAY_PER_CALL" ? (takenSlot ? "" : bookingNow ? "Booking your call now…" : "Your call is booked: see it below and on your calendar.") : "Your hours are ready: book a call or send your mentor something to review."}
              </div>
            </JustPaidMoment>
          )}
          {order.status === "PENDING_PAYMENT" && (
            <div className="alert">
              {slowPayment
                ? "Still confirming your payment with Stripe. Refresh this page in a minute. If you were charged and it still says this, contact us and we'll sort it out."
                : "Confirming your payment with Stripe… this page updates in a few seconds."}
            </div>
          )}
          {flash === "hours" && <div className="alert alert-success">Thanks! Your hours are added as soon as the payment goes through (refresh in a few seconds if you don&apos;t see them yet).</div>}
          {flash === "topup-cancelled" && <div className="alert">No hours were added and nothing was charged.</div>}
          {takenSlot && isBuyer && (
            <div className="alert alert-warning row-wrap" style={{ justifyContent: "space-between" }}>
              <span>Your call is paid for, but the time you picked ({fmtWhen(order.requestedCallStart)}) was taken while you were paying. Please pick another time.</span>
              <button className="btn btn-sm" onClick={() => setBooking(true)}>Pick a New Time</button>
            </div>
          )}

          {(isBuyer || isSeller) && <DecisionBanner order={order} isBuyer={isBuyer} onChanged={reload} />}

          {phase === "WORKING" && order.lastRequestNote && (order.lastCallUsedAt || order.lastRevisionUsedAt) && (
            <div className="card stack-sm" style={{ borderColor: "var(--tint-2)" }}>
              <b>{isSeller ? `${first(order.buyer?.name)} asked for` : "You asked for"} {order.lastCallUsedAt ? "one last call" : "one last revision"}</b>
              <p className="text-secondary" style={{ whiteSpace: "pre-wrap" }}>{order.lastRequestNote}</p>
              <span className="text-muted small">{isSeller ? "When it's done, mark the work complete again. They'll then have 48 hours to approve." : "When your mentor marks the work complete again, you'll have 48 hours to approve."}</span>
            </div>
          )}

          {phase === "APPROVED" && (
            <div className="alert alert-success">
              {order.autoApproved ? "Approved automatically after 48 hours." : "Approved."}{" "}
              {isSeller ? `Your earnings for it, including unused hours, are paid with the monthly payout on the 24th.` : "Thanks for working with MentorsMD."}
            </div>
          )}

          {(isBuyer || isSeller) && <PlanCard order={order} isBuyer={isBuyer} open={phase === "WORKING" || phase === "AWAITING_STUDENT"} onChanged={reload} />}

          {/* Hours */}
          <div className="card stack" style={{ gap: 16 }}>
            <div className="between"><b className="card-title">Hours</b>{order.rateCents ? <span className="text-muted small">{money(order.rateCents)} an hour</span> : null}</div>
            <HoursMeter order={order} />
            {isBuyer && phase === "WORKING" && (
              <div className="row-wrap">
                <button className="btn btn-primary btn-sm" disabled={h.left < 30} onClick={() => setBooking(true)}>Book a Call from Your Hours</button>
                <span className="text-muted small">{h.left >= 30 ? "30 or 60 minutes, on your mentor's calendar. No payment needed." : "No hours left for a call."}</span>
              </div>
            )}
            {isBuyer && (phase === "WORKING" || phase === "AWAITING_STUDENT") && (
              <div className={`alert ${h.left <= LOW_HOURS_MINUTES ? "alert-warning" : "alert-blue"} row-wrap`} style={{ justifyContent: "space-between" }}>
                <span>{h.left <= LOW_HOURS_MINUTES ? `Running low? You have ${shortHours(h.left)} left.` : "Need more time? Add hours at the same rate."}</span>
                <button className="btn btn-sm" onClick={() => setAdding(true)}>Add Hours</button>
              </div>
            )}
            {isSeller && showLowHours(order) && (
              <div className="alert alert-warning">
                {first(order.buyer?.name) || "Your student"} has {shortHours(h.left)} left (booked calls count as used). We&apos;ve emailed them a reminder that they can add hours. If the work needs more time than that, suggest how many more hours you expect.
              </div>
            )}
            {isSeller && phase === "WORKING" && (
              <div className="row-wrap">
                <button className="btn btn-sm" onClick={() => setSuggesting(true)}>Suggest More Hours</button>
                <span className="text-muted small">If the work will take longer than the hours left. {first(order.buyer?.name) || "The student"} gets a message and a one-click Add hours button.</span>
              </div>
            )}
            {isSeller && phase === "WORKING" && (
              <div className="stack-sm">
                <b className="small">Log Written Work</b>
                <LogWrittenWork order={order} onLogged={reload} />
              </div>
            )}
          </div>

          {/* Calls */}
          {(upcoming.length > 0 || past.length > 0) && (
            <div className="card stack" style={{ gap: 12 }}>
              <b className="card-title">Calls</b>
              {upcoming.map((b: any) => (
                <CallRow key={b.id} booking={b} order={order} canManage={isBuyer || isSeller} isSeller={isSeller} isAdmin={isAdmin} blocked={blocked} onChanged={reload} />
              ))}
              {past.length > 0 && (
                <div className="stack-sm">
                  <b className="small">Past Calls</b>
                  {past.map((b: any) => (
                    <div key={b.id} className="stack-sm" style={{ gap: 4 }}>
                      <span className="small">{fmtWhen(b.startTime)} · {Math.round((new Date(b.endTime).getTime() - new Date(b.startTime).getTime()) / 60000)} min</span>
                      <PastCallOutcome booking={b} order={order} viewer={isBuyer ? "student" : isSeller ? "mentor" : "admin"} />
                      {!isBuyer && <Attendance booking={b} order={order} />}
                      {(isSeller || isAdmin) && b.recordings && <Recordings booking={b} watchUrl={isSeller ? (id) => `/api/orders/${order.id}/recordings/${id}` : undefined} />}
                    </div>
                  ))}
                </div>
              )}
              <p className="notice">{isSeller ? "You can watch recordings of your own calls here. They're deleted 60 days after the package is closed." : RECORDING_NOTICE}</p>
            </div>
          )}

          {/* Dispute thread */}
          {order.disputed && (
            <div className="card stack dispute-card">
              <b className="card-title">Dispute: Conversation with the MentorsMD Team</b>
              <span className="text-secondary">An admin reviews it and decides. Reply here if they ask for more details.</span>
              <div className="msg-thread ph-no-capture">
                {disputeMessages.length === 0 && (disputeFailed
                  ? <p className="text-muted">Couldn&apos;t load the conversation. <button type="button" className="link-btn link" onClick={reloadDispute}>Try Again</button></p>
                  : <LoadingBlock title={false} lines={2} />)}
                {disputeMessages.map((m: any) => (
                  <div key={m.id} className={`msg-bubble ${m.senderId === viewer.id ? "msg-mine" : "msg-theirs"}`}>
                    <div style={{ fontSize: 12, opacity: 0.85, marginBottom: 2 }}>{m.sender?.name} {m.sender?.role === "ADMIN" && <StaffBadge />}</div>
                    {m.body}
                  </div>
                ))}
              </div>
              {order.status === "IN_ESCROW" && (
                <div className="row">
                  <input className="input grow" style={{ marginBottom: 0 }} aria-label="Reply to the dispute" placeholder="Reply…" value={disputeDraft} onChange={(e) => setDisputeDraft(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") replyToDispute(); }} />
                  <button className="btn" disabled={disputeSending} onClick={replyToDispute}>Send</button>
                </div>
              )}
              {disputeError && <div role="alert" className="alert alert-danger">{disputeError}</div>}
            </div>
          )}

          {/* Messages + shared files */}
          {(isBuyer || isSeller) && order.conversationId && (
            <div className="card" id="messages" style={{ scrollMarginTop: 90 }}><PackageThread order={order} viewerId={viewer.id} /></div>
          )}

          {/* Hours log */}
          <Collapsible title="Hours Log" count={(order.hourEntries || []).length}>
            <HoursLog entries={order.hourEntries} />
          </Collapsible>

          {/* Review */}
          {isBuyer && phase === "APPROVED" && !order.review && (
            <div className="card stack">
              <b className="card-title">Leave a Review for {first(order.seller?.name)}</b>
              <div className="row" style={{ gap: 4 }} role="radiogroup" aria-label="Rating">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button key={n} role="radio" aria-checked={reviewRating === n} aria-label={`${n} star${n > 1 ? "s" : ""}`} onClick={() => setReviewRating(n)}
                    style={{ background: "none", border: "none", cursor: "pointer", fontSize: 28, color: n <= reviewRating ? "var(--primary)" : "var(--line)", padding: 0 }}>★</button>
                ))}
              </div>
              <textarea className="input" style={{ marginBottom: 0 }} maxLength={2000} aria-label="Your review (optional)" placeholder="What was it like working together? (optional)" value={reviewComment} onChange={(e) => setReviewComment(e.target.value)} />
              {reviewError && <div role="alert" className="alert alert-danger">{reviewError}</div>}
              <button className="btn btn-primary" style={{ alignSelf: "flex-start" }} disabled={!reviewRating || busy} onClick={review}>Submit Review</button>
            </div>
          )}
        </div>

        {/* ---------- Side ---------- */}
        <aside className="sticky-side">
          <div className="card stack" style={{ gap: 14 }}>
            <div className="row">
              <Avatar person={other} />
              <div className="stack-sm" style={{ gap: 0 }}>
                <span className="text-muted">{isSeller ? "Student" : "Mentor"}</span>
                <b>{other?.name}</b>
              </div>
            </div>
            <hr className="divider" />
            <div className="stack-sm small">
              <div className="between"><span className="text-secondary">Bought</span><span>{hoursLabel(order.minutesPurchased - (order.topUps || []).reduce((s: number, t: any) => s + t.minutes, 0))} · {money(order.amount)}</span></div>
              {(order.topUps || []).map((t: any) => (
                <div key={t.id} className="between"><span className="text-secondary">Hours Added {t.paidAt ? fmtDay(t.paidAt) : ""}</span><span>{hoursLabel(t.minutes)} · {money(t.amountCents)}</span></div>
              ))}
              {order.creditAppliedCents > 0 && <div className="between"><span className="text-secondary">Credit Applied</span><span>{money(order.creditAppliedCents)}</span></div>}
              {order.format && <div className="between"><span className="text-secondary">Format</span><span>{labelFor(FORMATS, order.format)}</span></div>}
              <div className="between"><span className="text-secondary">Started</span><span>{fmtDay(order.paidAt || order.createdAt)}</span></div>
            </div>
            {order.packageDescription && (
              <Collapsible title="What's Included" variant="inline">
                <p className="small text-secondary" style={{ whiteSpace: "pre-wrap" }}>{order.packageDescription}</p>
              </Collapsible>
            )}
          </div>

          {isAdmin && !isBuyer && !isSeller && (
            <div className="card stack" style={{ gap: 10 }}>
              <b>For Admins</b>
              <div className="stack-sm small">
                <div className="between"><span className="text-secondary">Kind</span><span>{KIND_LABEL[order.kind] || order.kind}</span></div>
                <div className="between"><span className="text-secondary">Status</span><span>{ADMIN_PHASE[phase] || phase}{phase === "AWAITING_STUDENT" && order.responseDeadline ? ` (until ${fmtWhen(order.responseDeadline)})` : ""}</span></div>
                <div className="between"><span className="text-secondary">Hours Bought</span><span>{shortHours(h.purchased)} at {money(order.rateCents || 0)}/hr</span></div>
                <div className="between"><span className="text-secondary">Used / Reserved / Left</span><span>{shortHours(h.used)} / {shortHours(h.reserved)} / {shortHours(h.left)}</span></div>
                <div className="between"><span className="text-secondary">Added Hours</span><span>{money((order.topUps || []).reduce((s: number, t: any) => s + t.amountCents, 0))}</span></div>
                <div className="between"><span className="text-secondary">Credit Applied</span><span>{money((order.creditAppliedCents || 0) + (order.topUps || []).reduce((s: number, t: any) => s + (t.creditAppliedCents || 0), 0))}</span></div>
                {order.refundedCreditCents > 0 && <div className="between"><span className="text-secondary">Refunded as Credit</span><span>{money(order.refundedCreditCents)}</span></div>}
                {(order.lastCallUsedAt || order.lastRevisionUsedAt) && <div className="between"><span className="text-secondary">Last Request</span><span>{order.lastCallUsedAt ? "One last call" : "One last revision"}</span></div>}
                {order.approvedAt && <div className="between"><span className="text-secondary">Approved</span><span>{fmtDay(order.approvedAt)}{order.autoApproved ? " (automatically)" : ""}</span></div>}
                <div className="between"><span className="text-secondary">Hours Paid to Mentor</span><span>{shortHours((order.hourEntries || []).filter((e: any) => !e.voidedAt && e.payoutId).reduce((s: number, e: any) => s + e.minutes, 0) + (order.payout ? order.unusedMinutesPaid || 0 : 0))}</span></div>
                <div className="between"><span className="text-secondary">Payout</span><span>{order.payout ? `${periodLabel(order.payout.period)} · ${PAYOUT_STATUS_LABEL[order.payout.status] || order.payout.status}` : order.status === "COMPLETED" ? `Next payout, ${payoutDayLabel(nextPayoutDay())}` : "Not settled yet"}</span></div>
              </div>
            </div>
          )}

          {/* The student's "About you" (lib/studentProfile.ts). */}
          {isSeller && <StudentCard studentId={order.buyerId} />}

          {isSeller && (
            <div className="card stack" style={{ gap: 10 }}>
              <b>Your Totals</b>
              <div className="stack-sm small">
                <div className="between"><span className="text-secondary">Hours Used</span><b>{shortHours(h.used)}</b></div>
                <div className="between"><span className="text-secondary">Hours Left</span><b>{shortHours(h.left)}</b></div>
                <div className="between"><span className="text-secondary">Calls Held</span><b>{h.callsHeld}</b></div>
                <div className="between"><span className="text-secondary">Earned So Far</span><b>{money(earnedCents)}</b></div>
                {h.left > 0 && phase !== "CLOSED" && <div className="between"><span className="text-secondary">Unused Hours (Paid on Approval)</span><span>{money(unusedCents)}</span></div>}
              </div>
              <span className="text-muted small">
                {order.payout
                  ? `Settled in your ${periodLabel(order.payout.period)} payout (${(PAYOUT_STATUS_LABEL[order.payout.status] || order.payout.status).toLowerCase()}).`
                  : `You earn ${100 - PLATFORM_FEE_PERCENT}% of each hour, paid monthly. Next payout: ${payoutDayLabel(nextPayoutDay())}.`}
                {order.disputed && !order.disputeResolvedAt ? " Hours on this package are held until the dispute is decided." : ""}
              </span>
            </div>
          )}

          {isSeller && (
            <div className="stack-sm">
              <button className="btn btn-ghost btn-sm btn-flush" style={{ color: "var(--muted)", alignSelf: "flex-start" }} onClick={() => setReporting(true)}>
                Report a Problem with {first(order.buyer?.name) || "This Student"}
              </button>
              <span className="text-muted small">Asked to do something you&apos;re not comfortable with? Tell us privately. You can also block them, which stops messages and calls (you can cancel booked calls any time) until we&apos;ve looked into it.</span>
            </div>
          )}

          {isSeller && phase === "WORKING" && (
            <div className="card stack-sm">
              <button className="btn btn-primary btn-block" disabled={!!blocker || busy} onClick={markComplete}>Mark Work Complete</button>
              <span className="text-muted small">{blocker || "When you're done (any time). The student then has 48 hours to approve, or to ask for one last call or revision."}</span>
            </div>
          )}

          {(isBuyer || isSeller) && (
            <div className="card stack-sm">
              <b>Shared Files</b>
              <SharedFiles files={order.files} viewerId={viewer.id} workEntries={order.hourEntries} />
            </div>
          )}

          {isBuyer && phase === "WORKING" && (
            <div className="card stack-sm">
              <span className="text-muted small">Something wrong? Message your mentor first. If that doesn&apos;t sort it out:</span>
              <ReportProblem orderId={order.id} onChanged={reload} />
            </div>
          )}

          {error && <div role="alert" className="alert alert-danger">{error}</div>}
        </aside>
      </div>

      {isBuyer && (
        <>
          <BookCallModal open={booking} onClose={() => setBooking(false)} mentorId={order.sellerId} mentorName={order.seller?.name} mentorPhotoUrl={order.seller?.photoUrl} orderId={order.id} minutesLeft={h.left} onBooked={reload} />
          <AddHoursModal open={adding} onClose={() => setAdding(false)} order={order} initialHours={addPreset} />
        </>
      )}
      {isSeller && <SuggestHoursModal open={suggesting} onClose={() => setSuggesting(false)} order={order} />}
      {isSeller && order.buyer && (
        <ReportDialog
          open={reporting}
          onClose={() => setReporting(false)}
          subject={{ id: order.buyerId, name: order.buyer.name || "Student" }}
          conversationId={order.conversationId || undefined}
          orderId={order.id}
          onDone={(didBlock) => {
            if (!didBlock) return;
            setBlocked(true);
            reload();
          }}
        />
      )}
    </div>
  );
}
