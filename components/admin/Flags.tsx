"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Collapsible, EmptyState, LoadingBlock, StaffBadge, StatusBadge } from "@/components/ui";
import { ShowMore } from "@/components/admin/ShowMore";
import { orderStatus } from "@/lib/statusLabels";
import { money } from "@/lib/options";
import { useConfirm } from "@/components/ConfirmDialog";
import { fmtDateTime } from "@/lib/format";
import { isDisputeOpen } from "@/lib/disputeOpen";
import { ModerateReviewButton } from "@/components/ReviewActions";
import { LoadFailed } from "@/components/LoadFailed";

// Admin -> Flags (#87): reports, disputes and automatic flags in one
// queue, most severe first. Evidence is shown with the matching words
// highlighted. Actions: Dismiss / Warn / Pause / Remove.

export const SEVERITY: Record<number, { label: string; cls: string }> = {
  3: { label: "High", cls: "badge-danger" },
  2: { label: "Medium", cls: "badge-warning" },
  1: { label: "Low", cls: "" },
};

const KIND_LABEL: Record<string, string> = {
  REPORT: "Report",
  DISPUTE: "Dispute",
  LANGUAGE: "Language",
  OFF_SITE: "Off-Site",
  GHOSTWRITING: "Ghostwriting",
  CREDENTIALS: "Login Details",
  LINK: "Unsafe Link",
  AI: "AI Check",
  PERFORMANCE: "Performance",
  BLOCKED_MESSAGE: "Blocked Message",
  MINOR: "Under 18",
  CALL: "Missed Call",
};
export const kindLabel = (k: string) => KIND_LABEL[k] || k;

const ACTION_LABEL: Record<string, string> = {
  DISMISS: "Dismissed",
  WARN: "Warned",
  PAUSE: "Paused",
  REMOVE: "Removed",
  REFUND: "Refunded",
  RELEASE: "Released to Mentor",
  AUTO_PAUSE: "Paused Automatically",
  REVIEW_REMOVED: "Review Removed",
};

const roleWord = (r?: string) => (r === "SELLER" ? "mentor" : r === "BUYER" ? "student" : r === "ADMIN" ? "admin" : "");

function sourceLine(f: any) {
  if (f.source === "USER") return f.reporter ? `Reported by ${f.reporter.name} (${roleWord(f.reporter.role)})` : "Reported";
  if (f.source === "AI") return "AI check";
  if (f.source === "CRON") return "Daily check";
  if (f.source === "SYSTEM") return "System";
  return "Automatic";
}

// Evidence with the matched words/phrases highlighted.
export function Highlighted({ text, matches }: { text: string; matches: string[] }) {
  const terms = (matches || []).filter((m) => m && m.length > 1);
  if (!terms.length) return <>{text}</>;
  const re = new RegExp(`(${terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "gi");
  const parts = text.split(re);
  return (
    <>
      {parts.map((p, i) => (i % 2 === 1 ? <mark key={i}>{p}</mark> : <Fragment key={i}>{p}</Fragment>))}
    </>
  );
}

export function FlagsAdmin({ onChanged }: { onChanged?: () => void }) {
  const [view, setView] = useState<"open" | "closed">("open");
  // Both lists load together so each tab can show its count (the server
  // sends the last 150 handled flags, and the full count).
  const [lists, setLists] = useState<{ open: any[]; closed: any[]; counts: { open: number; high: number; handled: number } } | null>(null);
  const [kind, setKind] = useState("ALL");
  const [failed, setFailed] = useState(false);

  const load = useCallback(() => {
    setFailed(false);
    const get = (v: string) => fetch(`/api/admin/flags?view=${v}`).then((r) => (r.ok ? r.json() : Promise.reject()));
    Promise.all([get("open"), get("closed")])
      .then(([o, c]) => setLists({ open: o.flags || [], closed: c.flags || [], counts: { open: 0, high: 0, handled: 0, ...o.counts } }))
      .catch(() => setFailed(true));
  }, []);
  useEffect(load, [load]);

  const data = lists ? { flags: lists[view], counts: lists.counts } : null;
  const kinds = Array.from(new Set((data?.flags || []).map((f) => f.kind)));
  // A type that isn't in this tab (or was just cleared) counts as All.
  const kindNow = kinds.includes(kind) ? kind : "ALL";
  const flags = (data?.flags || []).filter((f) => kindNow === "ALL" || f.kind === kindNow);

  return (
    <section className="stack-sm" id="flags">
      <div className="between" style={{ flexWrap: "wrap", gap: 10 }}>
        <h2 className="block-title">Flags</h2>
        {data && data.counts.high > 0 && <span className="badge badge-danger">{data.counts.high} High Severity Open</span>}
      </div>
      <p className="text-secondary">Reports from students and mentors, disputes, and automatic flags (word filter, off-site contact, ghostwriting, links, AI check, daily performance checks). Most serious first. Three upheld flags (Warn, Pause or Remove) about the same person within 90 days pauses their account automatically.</p>
      <div className="row-wrap">
        <div className="tabs adm-tabs-inline" role="tablist" aria-label="Flags">
          <button type="button" role="tab" className="tab" aria-selected={view === "open"} onClick={() => setView("open")}>
            Open {lists && <span className="tab-count">{lists.counts.open}</span>}
          </button>
          <button type="button" role="tab" className="tab" aria-selected={view === "closed"} onClick={() => setView("closed")}>
            Handled {lists && <span className="tab-count">{lists.counts.handled}</span>}
          </button>
        </div>
        {kinds.length > 1 && (
          <select className="input" style={{ width: "auto", marginBottom: 0 }} value={kindNow} onChange={(e) => setKind(e.target.value)} aria-label="Filter by type">
            <option value="ALL">All Types</option>
            {kinds.map((k) => <option key={k} value={k}>{kindLabel(k)}</option>)}
          </select>
        )}
      </div>
      {failed && <LoadFailed onRetry={load} />}
      {data === null && !failed && <LoadingBlock lines={2} cards={2} title={false} />}
      {data && flags.length === 0 && <EmptyState>{view === "open" ? "Nothing to review. Nice." : "No handled flags yet."}</EmptyState>}
      {view === "closed" && lists && lists.counts.handled > lists.closed.length && <p className="text-muted small">Showing the newest {lists.closed.length} handled flags.</p>}
      {view === "open" && lists && lists.counts.open > lists.open.length && <p className="text-muted small">Showing the {lists.open.length} most serious open flags.</p>}
      {flags.map((f) => (
        <FlagCard key={f.id} flag={f} onDone={() => { load(); onChanged?.(); }} />
      ))}
    </section>
  );
}

function FlagCard({ flag: f, onDone }: { flag: any; onDone: () => void }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [thread, setThread] = useState<any[] | null>(null);
  const [showThread, setShowThread] = useState(false);
  const [threadFailed, setThreadFailed] = useState(false);
  const sev = SEVERITY[f.severity] || SEVERITY[1];
  const subject = f.subject;
  const open = f.status === "OPEN";
  const disputeOpen = f.kind === "DISPUTE" && !!f.order && isDisputeOpen(f.order);

  const { ask, dialog } = useConfirm();

  // Sends the decision; returns an error message for the pop-up, or nothing.
  async function send(action: string, n: string): Promise<string | void> {
    const res = await fetch(`/api/admin/flags/${f.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, note: n || null }),
    }).catch(() => Response.error());
    const d = await res.json().catch(() => ({}));
    if (!res.ok) return d.error || "That didn't work.";
    onDone();
  }

  async function act(action: string) {
    const who = subject?.name || "this person";
    if (action === "PAUSE" || action === "WARN" || action === "REMOVE") {
      const opts =
        action === "PAUSE"
          ? { title: `Pause ${who}'s Account Pending Review?`, body: `${subject?.role === "SELLER" ? "Their profile is hidden from search." : "They can't send messages."} They get an email.`, confirmLabel: "Pause", reason: { label: "Note (Optional, Kept on Record)", initial: note } }
          : action === "WARN"
          ? { title: `Email ${who} a Warning?`, body: `About "${f.reason}". Your note is included in the email.`, confirmLabel: "Send Warning", reason: { label: "Note to Include (Optional)", initial: note } }
          : { title: `Remove ${who}?`, body: "They'll be hidden and can't log in.", confirmLabel: "Remove", danger: true, reason: { label: "Reason (Kept on Record)", required: true, initial: note }, typeToConfirm: subject?.name || "REMOVE" };
      await ask({ ...opts, run: (n) => send(action, n) });
      return;
    }
    setBusy(true);
    setMsg("");
    const err = await send(action, note);
    setBusy(false);
    if (err) setMsg(err);
  }

  function loadThread() {
    setThreadFailed(false);
    fetch(`/api/admin/flags/${f.id}`).then((r) => (r.ok ? r.json() : Promise.reject())).then((d) => setThread(d.messages || [])).catch(() => setThreadFailed(true));
  }
  function toggleThread() {
    setShowThread((s) => !s);
    if (thread === null) loadThread();
  }

  return (
    <div className={`card stack-sm flag-card sev-${f.severity}`} style={{ padding: 18 }}>
      {dialog}
      <div className="between" style={{ flexWrap: "wrap", gap: 8 }}>
        <span className="row-wrap" style={{ gap: 6 }}>
          <span className={`badge ${sev.cls}`}>{sev.label}</span>
          <span className="badge badge-brand">{kindLabel(f.kind)}</span>
          <span className="text-muted small">{sourceLine(f)} · {fmtDateTime(f.createdAt)}</span>
        </span>
        {!open && (
          <span className="badge badge-success" style={{ whiteSpace: "normal" }}>
            {ACTION_LABEL[f.action] || f.status}{f.resolvedBy ? ` By ${f.resolvedBy.name}` : ""}{f.resolvedAt ? ` · ${fmtDateTime(f.resolvedAt)}` : ""}
          </span>
        )}
      </div>
      <b style={{ fontSize: 16 }}>{f.reason}</b>
      {subject && (
        <span className="small row-wrap" style={{ gap: 6 }}>
          About <b>{subject.name}</b> ({roleWord(subject.role)}) · {subject.email}
          {subject.safetyHoldAt && <span className="badge badge-warning">On Hold</span>}
          {subject.profileStatus === "REMOVED" && <span className="badge badge-danger">Removed</span>}
          {subject.role === "SELLER" && <Link href={`/mentors/${subject.id}`} className="link">Profile</Link>}
        </span>
      )}
      {f.details && <p className="text-secondary small" style={{ whiteSpace: "pre-wrap", lineHeight: 1.55 }}>{f.details}</p>}
      {f.evidence && (
        <div className="evidence">
          <Highlighted text={f.evidence} matches={f.matches} />
        </div>
      )}
      {f.review && (
        <div className="row-wrap">
          {f.review.removedAt && <span className="badge badge-danger">Review Is Off the Site</span>}
          <ModerateReviewButton reviewId={f.review.id} author={f.review.buyer.name} removed={!!f.review.removedAt} onDone={onDone} />
        </div>
      )}
      {f.order && (
        <span className="small">
          Order: <b>{f.order.gig.title}</b> · {money(f.order.amount)} · <StatusBadge order={f.order} audience="admin" />{f.order.disputed && orderStatus(f.order, "admin").tone !== "danger" ? " · disputed" : ""} ·{" "}
          <Link href={`/orders/${f.order.id}`} className="link">Open Order</Link>
          {f.kind === "DISPUTE" && open && <> · refund or release it under <a href="#disputes" className="link">Disputes</a></>}
        </span>
      )}
      {f.conversationId && (
        <button type="button" className="btn btn-sm btn-ghost btn-flush toggle-btn" style={{ alignSelf: "flex-start" }} aria-expanded={showThread} aria-controls={`flag-thread-${f.id}`} onClick={toggleThread}>
          {showThread ? "Hide Conversation" : "Show Conversation"}
        </button>
      )}
      {showThread && (
        <div id={`flag-thread-${f.id}`} className="msg-thread" style={{ maxHeight: 360, overflowY: "auto" }}>
          {threadFailed && <LoadFailed onRetry={loadThread} />}
          {thread === null && !threadFailed && <LoadingBlock lines={2} title={false} />}
          {thread?.length === 0 && <span className="text-muted">No messages.</span>}
          {thread?.map((m) => (
            <div key={m.id} className={`msg-bubble ${m.senderId === subject?.id ? "msg-theirs" : "msg-mine"}${m.id === f.messageId ? " adm-msg-flagged" : ""}`}>
              <div style={{ fontSize: 12, opacity: 0.8, marginBottom: 2 }}>
                {m.sender?.name} ({roleWord(m.sender?.role)}) {m.sender?.role === "ADMIN" && <StaffBadge />} · {fmtDateTime(m.createdAt)}
              </div>
              <Highlighted text={m.body} matches={m.id === f.messageId ? f.matches : []} />
              {m.attachmentName && (
                <div className="small" style={{ marginTop: 4 }}>
                  📎 <a href={`/api/files/message/${m.id}`} target="_blank" rel="noopener noreferrer" className="link">{m.attachmentName}</a>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      {f.resolutionNote && !open && <span className="text-muted small">Note: {f.resolutionNote}</span>}
      {msg && <div role="alert" className="alert alert-danger small">{msg}</div>}
      {open ? (
        <div className="stack-sm">
          <input className="input" style={{ marginBottom: 0 }} aria-label="Note" placeholder="Note (optional; included in a warning email, kept on record)" value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} />
          <div className="row-wrap">
            {!disputeOpen && <button className="btn btn-sm" disabled={busy} onClick={() => act("DISMISS")}>Dismiss</button>}
            {subject && subject.role !== "ADMIN" && (
              <>
                <button className="btn btn-sm btn-soft" disabled={busy} onClick={() => act("WARN")}>Warn</button>
                <button className="btn btn-sm" disabled={busy || !!subject.safetyHoldAt} onClick={() => act("PAUSE")}>{subject.safetyHoldAt ? "Already Paused" : "Pause"}</button>
                <button className="btn btn-sm btn-danger" disabled={busy || subject.profileStatus === "REMOVED"} onClick={() => act("REMOVE")}>{f.review ? "Remove Student" : "Remove"}</button>
              </>
            )}
          </div>
        </div>
      ) : (
        f.kind !== "DISPUTE" && (
          <button className="btn btn-sm btn-ghost" style={{ alignSelf: "flex-start" }} disabled={busy} onClick={() => act("REOPEN")}>Reopen</button>
        )
      )}
    </div>
  );
}

// Admin -> Action log (#98).
export function ActionLog() {
  const [rows, setRows] = useState<any[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const load = useCallback((before?: string) => {
    setBusy(true);
    setFailed(false);
    fetch(`/api/admin/actions${before ? `?before=${encodeURIComponent(before)}` : ""}`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => {
        setRows((prev) => (before ? [...(prev || []), ...(d.actions || [])] : d.actions || []));
        setHasMore(!!d.hasMore);
      })
      .catch(() => setFailed(true))
      .finally(() => setBusy(false));
  }, []);
  useEffect(() => load(), [load]);

  // The only section on its page, so no heading of its own (the page has one).
  return (
    <section className="stack-sm" id="action-log">
      <div className="between" style={{ gap: 8, flexWrap: "wrap" }}>
        <a className="btn btn-sm" style={{ marginLeft: "auto" }} href="/api/admin/actions?format=csv" download>Download CSV</a>
      </div>
      <Collapsible title="Recent Actions" count={rows ? rows.length : null} defaultOpen bodyClassName="adm-collapse-list">
        {rows === null && !failed && <LoadingBlock lines={4} title={false} />}
        {rows?.length === 0 && <EmptyState>Nothing yet.</EmptyState>}
        {rows?.map((a) => (
          <div key={a.id} className="list-row" style={{ flexWrap: "wrap" }}>
            <span className="text-muted small nowrap" style={{ minWidth: 120 }}>{fmtDateTime(a.createdAt)}</span>
            <span className="grow small">{a.summary}</span>
            <span className="badge">{a.admin?.name || "System"}</span>
          </div>
        ))}
        {failed && <LoadFailed onRetry={() => load(rows?.length ? rows[rows.length - 1].createdAt : undefined)} />}
        {hasMore && !failed && rows && rows.length > 0 && <ShowMore busy={busy} onClick={() => load(rows[rows.length - 1].createdAt)} />}
      </Collapsible>
    </section>
  );
}
