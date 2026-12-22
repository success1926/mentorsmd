"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Attendance, Recordings } from "@/components/Calls";
import { NEEDS_ADMIN, outcomeLabel } from "@/lib/callOutcomes";
import { useConfirm } from "@/components/ConfirmDialog";
import { Collapsible, EmptyState, LoadingBlock } from "@/components/ui";
import { LoadFailed } from "@/components/LoadFailed";
import { fmtDateTime } from "@/lib/format";

// The admin's choices for a past call (see /api/admin/calls/[id]/outcome).
const OVERRIDES = [
  { outcome: "HELD", label: "Count as Held", title: "Count This Call as Held?", confirm: "It's used up, and nobody is emailed." },
  { outcome: "FREE_REBOOK", label: "Give a Free Rebook", title: "Give a Free Rebook?", confirm: "The call no longer counts, so the student can book another. Nobody is emailed, so tell them yourself." },
  { outcome: "STUDENT_NO_SHOW", label: "Mark Student No-Show", title: "Mark as a Student No-Show?", confirm: "The call counts as used, and both get the no-show email." },
  { outcome: "MENTOR_NO_SHOW", label: "Mark Mentor No-Show", title: "Mark as a Mentor No-Show?", confirm: "The call's time goes back to the student's hours (a free rebook), and both get the no-show email." },
];

// Waiting for an admin's decision. Free intro calls are automatic, so never.
const needsDecision = (c: any) => !c.intro && !!c.outcome && NEEDS_ADMIN.includes(c.outcome);
// How many calls the server sends (app/api/admin/calls).
const MAX_CALLS = 200;

// Filter tabs for the past calls, each with how many it holds.
const PAST_FILTERS: { key: string; label: string; test: (c: any) => boolean }[] = [
  { key: "ALL", label: "All", test: () => true },
  { key: "NEEDS", label: "Needs a Decision", test: needsDecision },
  { key: "HELD", label: "Held", test: (c) => c.outcome === "HELD" },
  { key: "NO_SHOW", label: "No-Shows", test: (c) => c.outcome === "STUDENT_NO_SHOW" || c.outcome === "MENTOR_NO_SHOW" },
  { key: "REBOOK", label: "Free Rebooks", test: (c) => c.outcome === "FREE_REBOOK" },
  { key: "PENDING", label: "Not Decided Yet", test: (c) => !c.outcome },
];

function OutcomeBadge({ c }: { c: any }) {
  if (!c.outcome) return <span className="badge">Not Decided Yet</span>;
  const tone = c.outcome === "HELD" ? "badge-success" : NEEDS_ADMIN.includes(c.outcome) ? "badge-warning" : c.outcome === "MENTOR_NO_SHOW" ? "badge-danger" : "";
  return (
    <span className={`badge ${tone}`}>
      {outcomeLabel(c.outcome)}
      {c.outcomeById ? " (Set by an Admin)" : " (Automatic)"}
    </span>
  );
}

// Admin -> Calls & recordings: upcoming and past calls, attendance,
// recordings, each past call's outcome (with buttons to change it), and
// the "Connect Daily webhook" button. Free intro calls are listed too
// (labelled INTRO, no package); their outcome is automatic and can't be
// changed here.
export function CallsAdmin() {
  const [data, setData] = useState<{ calls: any[]; setup: any } | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [hookMsg, setHookMsg] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [outcomeMsg, setOutcomeMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pastFilter, setPastFilter] = useState("ALL");
  const [failed, setFailed] = useState(false);
  const { ask, dialog } = useConfirm();
  const router = useRouter();
  const load = () => {
    setFailed(false);
    fetch("/api/admin/calls").then((r) => (r.ok ? r.json() : Promise.reject())).then((d) => setData({ calls: d.calls || [], setup: d.setup || {} })).catch(() => setFailed(true));
  };
  useEffect(() => {
    load();
  }, []);

  async function setOutcome(c: any, o: (typeof OVERRIDES)[number]) {
    setBusy(c.id);
    setOutcomeMsg(null);
    const done = await ask({
      title: o.title,
      body: o.confirm,
      confirmLabel: o.label,
      run: async () => {
        const res = await fetch(`/api/admin/calls/${c.id}/outcome`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ outcome: o.outcome }) }).catch(() => Response.error());
        if (!res.ok) return (await res.json().catch(() => ({}))).error || "Couldn't save that";
      },
    });
    setBusy(null);
    if (done === null) return;
    setOutcomeMsg({ ok: true, text: `Saved: ${outcomeLabel(o.outcome)}.` });
    load();
    router.refresh(); // the count in the menu
  }

  async function connectWebhook() {
    setHookMsg("");
    setBusy("webhook");
    const res = await fetch("/api/admin/daily-webhook", { method: "POST" }).catch(() => Response.error());
    const d = await res.json().catch(() => ({}));
    setBusy(null);
    if (!res.ok) return setHookMsg(d.error || "Couldn't connect the webhook");
    setSecret(d.secret);
  }

  const now = Date.now();
  const calls = data?.calls || [];
  const past = calls.filter((c) => new Date(c.endTime).getTime() < now && c.status !== "CANCELLED");
  const upcoming = calls.filter((c) => new Date(c.endTime).getTime() >= now && c.status === "BOOKED").reverse();
  const setup = data?.setup || {};
  const undecided = past.filter(needsDecision).length;
  const activeFilter = PAST_FILTERS.find((f) => f.key === pastFilter) || PAST_FILTERS[0];
  const shownPast = past.filter(activeFilter.test);

  // Opened from a link (?open=<call id>, e.g. the admin search box): open
  // its list, scroll to it and outline it.
  const openId = useSearchParams()?.get("open") || null;
  const scrolledTo = useRef<string | null>(null);
  useEffect(() => {
    if (!data || !openId || scrolledTo.current === openId) return;
    scrolledTo.current = openId;
    window.setTimeout(() => document.getElementById(`call-${openId}`)?.scrollIntoView({ block: "center" }), 50);
  }, [data, openId]);
  const mark = (id: string) => (id === openId ? { outline: "2px solid var(--primary)", outlineOffset: 4, borderRadius: 8 } : {});

  return (
    <section className="stack-sm" id="calls">
      {dialog}
      {data && (
        <div className="row-wrap small">
          <span className={`badge ${setup.video ? "badge-success" : "badge-danger"}`}>{setup.video ? "Video On" : "Video Off: Set DAILY_API_KEY"}</span>
          <span className={`badge ${setup.recording ? "badge-success" : ""}`}>{setup.recording ? "Recording On" : "Recording Off"}</span>
          <span className={`badge ${setup.webhookSecret ? "badge-success" : "badge-warning"}`}>{setup.webhookSecret ? "Attendance Webhook Secured" : "Attendance Webhook Not Secured"}</span>
          {setup.video && !setup.webhookSecret && !secret && <button className="btn btn-sm" disabled={busy === "webhook"} onClick={connectWebhook}>{busy === "webhook" ? "Connecting…" : "Connect Daily Webhook"}</button>}
        </div>
      )}
      {hookMsg && <div className="alert alert-danger">{hookMsg}</div>}
      {secret && (
        <div className="alert alert-success stack-sm">
          <b>Webhook connected.</b>
          <span>Copy this secret into Vercel → Settings → Environment Variables as <code>DAILY_WEBHOOK_SECRET</code>, then redeploy:</span>
          <input className="input" readOnly value={secret} onFocus={(e) => e.target.select()} style={{ fontFamily: "ui-monospace, monospace", fontSize: 13, marginBottom: 0 }} />
        </div>
      )}
      <span className="text-secondary">Recordings are only for checking problems (disputes, no-shows). They&apos;re deleted automatically 60 days after the order closes.</span>
      <span className="text-secondary">
        About 30 minutes after each call ends, the site decides what happened from who joined: held (both there together for 10+ minutes),
        student no-show (the mentor joined, the student hadn&apos;t by 15 minutes in: the call is used), mentor no-show (the student joined, the
        mentor hadn&apos;t by 15 minutes in: the student gets a free rebook) or nobody joined (needs your decision). You can change any of them below.
      </span>
      {undecided > 0 && <div className="alert alert-warning">{undecided} past call{undecided === 1 ? " needs" : "s need"} a decision: open &quot;Past 60 Days&quot; below.</div>}
      {outcomeMsg && <div role="status" className={`alert ${outcomeMsg.ok ? "alert-success" : "alert-danger"}`}>{outcomeMsg.text}</div>}
      {failed && <LoadFailed onRetry={load} />}
      {!data && !failed && <LoadingBlock lines={4} title={false} />}
      {data && <>
      <Collapsible title="Upcoming" count={upcoming.length} defaultOpen={upcoming.some((c) => c.id === openId)} bodyClassName="adm-collapse-list">
          {upcoming.length === 0 && <EmptyState>Nothing here yet.</EmptyState>}
          {upcoming.map((c) => (
            <div key={c.id} id={`call-${c.id}`} className="list-row" style={{ flexWrap: "wrap", ...mark(c.id) }}>
              <div className="grow stack-sm" style={{ gap: 2 }}>
                <b>{fmtDateTime(c.startTime)}</b>
                <span className="text-muted">{c.label} · {c.studentName} (student) with {c.mentorName} (mentor)</span>
              </div>
              {c.intro ? <span className="badge badge-blue">INTRO</span> : <Link href={`/orders/${c.order.id}`} className="btn btn-sm">Open Package</Link>}
            </div>
          ))}
      </Collapsible>
      <Collapsible title="Past 60 Days" count={past.length} defaultOpen={past.some((c) => c.id === openId)} bodyClassName="adm-collapse-list">
          {past.length > 0 && (
            <div className="tabs" role="tablist" aria-label="Filter past calls" style={{ marginBottom: 8 }}>
              {PAST_FILTERS.map((f) => (
                <button key={f.key} type="button" role="tab" className="tab" aria-selected={pastFilter === f.key} onClick={() => setPastFilter(f.key)}>
                  {f.label} <span className="tab-count">{past.filter(f.test).length}</span>
                </button>
              ))}
            </div>
          )}
          {past.length === 0 && <EmptyState>Nothing here yet.</EmptyState>}
          {past.length > 0 && shownPast.length === 0 && (
            <div className="row-wrap">
              <span className="text-muted">No calls match this filter.</span>
              <button type="button" className="btn btn-sm" onClick={() => setPastFilter("ALL")}>Clear Filters</button>
            </div>
          )}
          {shownPast.map((c) => (
            <div key={c.id} id={`call-${c.id}`} className="list-row" style={{ display: "block", ...mark(c.id) }}>
              <div className="between" style={{ flexWrap: "wrap", gap: 8 }}>
                <span className="stack-sm" style={{ gap: 2 }}>
                  <b>{fmtDateTime(c.startTime)}</b>
                  <span className="text-muted">{c.label} · {c.studentName} (student) with {c.mentorName} (mentor)</span>
                </span>
                <span className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                  {c.intro && <span className="badge badge-blue">INTRO</span>}
                  <OutcomeBadge c={c} />
                  {c.disputeOpen && <span className="badge badge-danger">Disputed</span>}
                  {!c.intro && <Link href={`/orders/${c.order.id}`} className="btn btn-sm">Open Package</Link>}
                </span>
              </div>
              <div className="stack-sm" style={{ paddingTop: 8 }}>
                <Attendance booking={c} order={c.order} />
                <Recordings booking={c} />
                <div className="row-wrap" style={{ gap: 6 }} hidden={c.intro}>
                  {OVERRIDES.filter((o) => o.outcome !== c.outcome).map((o) => (
                    <button key={o.outcome} className="btn btn-sm" disabled={busy === c.id} onClick={() => setOutcome(c, o)}>{o.label}</button>
                  ))}
                </div>
              </div>
            </div>
          ))}
      </Collapsible>
      {calls.length >= MAX_CALLS && <p className="text-muted small">Showing the newest {MAX_CALLS} calls.</p>}
      </>}
    </section>
  );
}
