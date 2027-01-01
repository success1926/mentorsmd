"use client";

import { useCallback, useEffect, useState } from "react";
import { LoadFailed } from "@/components/LoadFailed";
import { useConfirm } from "@/components/ConfirmDialog";

// "Sync to your calendar": a private calendar link (ICS feed) with the
// person's booked calls, plus one-click buttons for Google, Outlook and
// Apple. Used on the student Calendar, Calendar & availability (mentors,
// under Connected calendars) and the admin's /account.

function CopyField({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="field" style={{ marginBottom: 0 }}>
      <span className="field-label">{label}</span>
      <div className="row">
        <input className="input grow" style={{ marginBottom: 0, fontFamily: "ui-monospace, monospace" }} aria-label={label} readOnly value={value} onFocus={(e) => e.target.select()} />
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => {
            navigator.clipboard?.writeText(value).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }).catch(() => {}); // not allowed here: they can select the link and copy it
          }}
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
    </div>
  );
}

export function CalendarSync({ showTitle = true }: { showTitle?: boolean }) {
  // undefined = not known yet. "Connect" only shows once we know there is no
  // link: it makes a new one, which would stop a working one.
  const [feedUrl, setFeedUrl] = useState<string | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { confirm, dialog } = useConfirm();

  const load = useCallback(() => {
    setFailed(false);
    fetch("/api/profile/calendar").then((r) => (r.ok ? r.json() : Promise.reject())).then((d) => setFeedUrl(d.feedUrl ?? null)).catch(() => setFailed(true));
  }, []);
  useEffect(load, [load]);

  async function calendarFeed(method: "POST" | "DELETE") {
    if (method === "POST" && feedUrl && !(await confirm({ title: "Reset Your Calendar Link?", body: "The old link stops working and you'll need to add the new one to your calendar.", confirmLabel: "Reset Link" }))) return;
    setBusy(true);
    setError("");
    const res = await fetch("/api/profile/calendar", { method }).catch(() => Response.error());
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setError(d.error || "That didn't work. Try again.");
    setFeedUrl(d.feedUrl ?? null);
  }

  const webcal = feedUrl ? feedUrl.replace(/^https?:/, "webcal:") : "";

  return (
    <div className="stack">
      {dialog}
      {showTitle && <b className="card-title">Sync to Your Calendar</b>}
      <span className="text-secondary small">
        Your booked calls appear in your calendar and update on their own. This link is private, so don&apos;t share it.
      </span>
      {feedUrl ? (
        <>
          <div className="row-wrap">
            <a className="btn btn-sm" target="_blank" rel="noopener noreferrer" href={`https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}`}>Add to Google Calendar</a>
            <a className="btn btn-sm" target="_blank" rel="noopener noreferrer" href={`https://outlook.live.com/calendar/0/addfromweb?url=${encodeURIComponent(feedUrl)}&name=MentorsMD`}>Add to Outlook</a>
            <a className="btn btn-sm" href={webcal}>Add to Apple Calendar</a>
          </div>
          <span className="text-muted small">Use Google Calendar? It only takes a new calendar from a computer, so open this page there. It then shows on your phone too.</span>
          <CopyField label="Or Copy the Calendar Link" value={feedUrl} />
          <div className="row-wrap">
            <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => calendarFeed("POST")}>Reset Link</button>
            <button className="btn btn-ghost btn-sm" style={{ color: "var(--danger)" }} disabled={busy} onClick={() => calendarFeed("DELETE")}>Disconnect</button>
          </div>
        </>
      ) : failed ? (
        <LoadFailed text="Couldn't load your calendar link." onRetry={load} />
      ) : feedUrl === undefined ? (
        <span className="text-muted small">Loading…</span>
      ) : (
        <button className="btn btn-primary btn-sm" style={{ alignSelf: "flex-start" }} disabled={busy} onClick={() => calendarFeed("POST")}>Connect My Calendar</button>
      )}
      {error && <div role="alert" className="alert alert-danger small">{error}</div>}
    </div>
  );
}
