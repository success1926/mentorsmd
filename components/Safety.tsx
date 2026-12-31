"use client";

import { Fragment, useState } from "react";
import Link from "next/link";
import { Modal } from "@/components/Modal";
import { RULES_COPY, rulesRole } from "@/lib/onsiteRules";
import { Icon, ICONS } from "@/components/ui";
import { REPORT_REASONS, REVIEW_REPORT_REASONS } from "@/lib/reportReasons";
import { extractLinks, leavingHref } from "@/lib/linkText";
import { postJson } from "@/lib/postJson";

// Safety pieces shared by the message thread and profiles.

// The banner at the top of every conversation (#95).
export function IntegrityBanner({ role }: { role?: string | null }) {
  return (
    <div className="integrity-banner" role="note">
      <Icon d={ICONS.shield} size={18} />
      <span>
        <b>Keep everything on MentorsMD.</b> {RULES_COPY[rulesRole(role)].banner} Mentors give feedback and never write essays or applications. Never share
        passwords or contact info. See our <Link href="/community-guidelines" className="link">community guidelines</Link>.
      </span>
    </div>
  );
}

// Message text with links turned into "You're leaving MentorsMD" links.
export function MessageText({ text }: { text: string }) {
  if (!text) return null;
  const links = extractLinks(text);
  if (!links.length) return <>{text}</>;
  const parts: (string | { link: string })[] = [];
  let rest = text;
  for (const link of links) {
    const i = rest.toLowerCase().indexOf(link.toLowerCase());
    if (i < 0) continue;
    parts.push(rest.slice(0, i), { link: rest.slice(i, i + link.length) });
    rest = rest.slice(i + link.length);
  }
  parts.push(rest);
  return (
    <>
      {parts.map((p, i) =>
        typeof p === "string" ? (
          <Fragment key={i}>{p}</Fragment>
        ) : (
          <a key={i} className="msg-link" href={leavingHref(p.link)} target="_blank" rel="noopener noreferrer nofollow">
            {p.link}
          </a>
        )
      )}
    </>
  );
}

export type SendWarning = { kind: string; text: string };

// Shown when a message needs a second look before it goes out (#41/#92).
export function SendWarnings({ warnings, onSendAnyway, onEdit, busy }: { warnings: SendWarning[]; onSendAnyway: () => void; onEdit: () => void; busy?: boolean }) {
  const offSite = warnings.some((w) => w.kind === "OFF_SITE");
  return (
    <div className={`stack-sm send-warning ${offSite ? "rules-penalty" : "alert alert-warning"}`} role="alert">
      {offSite && <b className="rules-penalty-title">This Message Wasn&apos;t Sent</b>}
      {warnings.map((w) => (
        <span key={w.kind}>{w.text}</span>
      ))}
      <span className="small">{offSite ? "If you send it, our team will review it." : "If you send it anyway, our team may review this conversation."}</span>
      <div className="row-wrap">
        <button type="button" className="btn btn-sm btn-primary" onClick={onEdit}>Edit Message</button>
        <button type="button" className="btn btn-sm" disabled={busy} onClick={onSendAnyway}>{offSite ? "This Is a Mistake, Send It" : "Send Anyway"}</button>
      </div>
    </div>
  );
}

// "Confirm your email" notice, with a resend button (#37).
export function ConfirmEmailNotice() {
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [msg, setMsg] = useState("");
  async function resend() {
    setState("sending");
    const { ok, data: d } = await postJson("/api/email/send-verification");
    if (!ok) {
      setState("error");
      setMsg(d.error || "We couldn't send the email. Try again in a few minutes.");
    } else if (d.alreadyConfirmed) {
      setState("sent");
      setMsg("Your email is already confirmed. Refresh the page and send your message.");
    } else {
      setState("sent");
      setMsg("Sent! Open the link in the email, then come back and send your message.");
    }
  }
  return (
    <div className="alert alert-blue stack-sm send-warning" role="status">
      <span><b>Confirm your email to message mentors.</b> We sent a link to your email when you signed up. It keeps spam accounts out.</span>
      {msg && <span className={state === "error" ? "small" : "small strong"}>{msg}</span>}
      {state !== "sent" && (
        <button type="button" className="btn btn-sm" style={{ alignSelf: "flex-start" }} disabled={state === "sending"} onClick={resend}>
          {state === "sending" ? "Sending…" : "Resend the link"}
        </button>
      )}
    </div>
  );
}

function ReasonPicker({ reasons, value, onChange }: { reasons: readonly { value: string; label: string }[]; value: string; onChange: (v: string) => void }) {
  return (
    <div className="stack-sm" role="radiogroup" aria-label="Reason">
      {reasons.map((r) => (
        <label key={r.value} className="check" style={{ alignItems: "flex-start" }}>
          <input type="radio" name="report-reason" value={r.value} checked={value === r.value} onChange={() => onChange(r.value)} style={{ marginTop: 2 }} />
          <span>{r.label}</span>
        </label>
      ))}
    </div>
  );
}

// Report a review on a mentor's profile. The server finds who wrote it, so
// the page never needs their id.
export function ReviewReportDialog({ open, onClose, reviewId }: { open: boolean; onClose: () => void; reviewId: string }) {
  const [reason, setReason] = useState("");
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  async function submit() {
    if (!reason) return setError("Pick a reason.");
    setBusy(true);
    setError("");
    const { ok, data: d } = await postJson("/api/reports", { reviewId, reason, details });
    setBusy(false);
    if (!ok) return setError(d.error || "Couldn't send the report. Please try again.");
    setDone(true);
  }

  function close() {
    setReason("");
    setDetails("");
    setError("");
    setDone(false);
    onClose();
  }

  return (
    <Modal open={open} onClose={close} label="Report This Review">
      {done ? (
        <div className="stack">
          <h2 className="modal-title">Thanks for Telling Us</h2>
          <p className="text-secondary">Our team reviews every report, usually within a day. The person who wrote it isn&apos;t told who reported it.</p>
          <button className="btn btn-primary" onClick={close}>Done</button>
        </div>
      ) : (
        <div className="stack" style={{ gap: 12 }}>
          <h2 className="modal-title">Report This Review</h2>
          <span className="text-secondary small">Only the MentorsMD team sees this.</span>
          <ReasonPicker reasons={REVIEW_REPORT_REASONS} value={reason} onChange={setReason} />
          <label className="field" style={{ marginBottom: 0 }}>
            <span className="field-label">{reason === "OTHER" ? "What Happened?" : "Anything to Add? (Optional)"}</span>
            <textarea className="input" rows={3} maxLength={2000} value={details} onChange={(e) => setDetails(e.target.value)} style={{ marginBottom: 0 }} />
          </label>
          {error && <div role="alert" className="alert alert-danger">{error}</div>}
          <div className="row-wrap">
            <button className="btn btn-danger" disabled={busy} onClick={submit}>{busy ? "Sending…" : "Send Report"}</button>
            <button className="btn btn-ghost" onClick={close}>Cancel</button>
          </div>
        </div>
      )}
    </Modal>
  );
}

// Report someone (#44/#96), optionally blocking them too.
export function ReportDialog({
  open,
  onClose,
  subject,
  conversationId,
  messageId,
  orderId,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  subject: { id: string; name: string };
  conversationId?: string;
  messageId?: string;
  orderId?: string;
  onDone?: (blocked: boolean) => void;
}) {
  const [reason, setReason] = useState("");
  const [details, setDetails] = useState("");
  const [block, setBlock] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const first = subject.name.split(" ")[0];

  async function submit() {
    if (!reason) return setError("Pick a reason.");
    setBusy(true);
    setError("");
    const { ok, data: d } = await postJson("/api/reports", { subjectUserId: subject.id, reason, details, conversationId, messageId, orderId, block });
    setBusy(false);
    if (!ok) return setError(d.error || "Couldn't send the report. Please try again.");
    setDone(true);
    onDone?.(block);
  }

  function close() {
    setReason("");
    setDetails("");
    setBlock(false);
    setError("");
    setDone(false);
    onClose();
  }

  return (
    <Modal open={open} onClose={close} label={`Report ${subject.name}`}>
      {done ? (
        <div className="stack">
          <h2 className="modal-title">Thanks for Telling Us</h2>
          <p className="text-secondary">Our team reviews every report, usually within a day. {first} isn&apos;t told who reported them.{block ? ` You've also blocked ${first}.` : ""}</p>
          <p className="text-secondary small">If you&apos;re in danger, contact local emergency services first. Read our <Link href="/safety" className="link">safety tips</Link>.</p>
          <button className="btn btn-primary" onClick={close}>Done</button>
        </div>
      ) : (
        <div className="stack" style={{ gap: 12 }}>
          <h2 className="modal-title">Report {first}</h2>
          <span className="text-secondary small">{messageId ? "This message is attached to your report." : "Tell us what happened. Reports are private."}</span>
          <ReasonPicker reasons={REPORT_REASONS} value={reason} onChange={setReason} />
          <label className="field" style={{ marginBottom: 0 }}>
            <span className="field-label">Anything else we should know? {reason === "OTHER" ? "" : "(optional)"}</span>
            <textarea className="input" rows={3} maxLength={2000} value={details} onChange={(e) => setDetails(e.target.value)} style={{ marginBottom: 0 }} />
          </label>
          <label className="check">
            <input type="checkbox" checked={block} onChange={(e) => setBlock(e.target.checked)} />
            <span>Also block {first} (neither of you can message the other or book calls)</span>
          </label>
          {error && <div role="alert" className="alert alert-danger">{error}</div>}
          <div className="row-wrap">
            <button className="btn btn-danger" disabled={busy} onClick={submit}>{busy ? "Sending…" : "Send report"}</button>
            <button className="btn btn-ghost" onClick={close}>Cancel</button>
          </div>
        </div>
      )}
    </Modal>
  );
}

export async function setBlocked(userId: string, blocked: boolean) {
  const { ok, data } = blocked ? await postJson("/api/blocks", { userId }) : await postJson(`/api/blocks?userId=${encodeURIComponent(userId)}`, undefined, "DELETE");
  if (!ok) throw new Error(data.error || "That didn't work");
}
