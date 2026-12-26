"use client";

import { useCallback, useEffect, useMemo, useRef, useState, use } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { useConfirm } from "@/components/ConfirmDialog";
import { LoadingBlock, PageHeader } from "@/components/ui";
import { fmtDateTime } from "@/lib/format";
import { titleCase } from "@/lib/titleCase";
import { useUnsavedWarning } from "@/lib/hooks/useUnsavedWarning";
import { GROUP_LABELS, parseTiming, renderEmail, sampleValues, validateTemplate, waitLabel, type EmailDef, type EmailVar } from "@/lib/emailTemplates";

type Saved = { subject: string; body: string; updatedAt: string; updatedBy: string | null } | null;
type Schedule = { enabled: boolean; timing: string; updatedAt: string | null; updatedBy: string | null } | null;

// Reminder emails (sent by the daily cron, lib/scheduledEmails.ts): switch
// on or off, and when to send them.
function ReminderSettings({ def, schedule, onSaved }: { def: EmailDef; schedule: NonNullable<Schedule>; onSaved: () => void }) {
  const [enabled, setEnabled] = useState(schedule.enabled);
  const [timing, setTiming] = useState(schedule.timing);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const { confirm, dialog } = useConfirm();
  const parsed = parseTiming(timing);
  const dirty = enabled !== schedule.enabled || timing.trim() !== schedule.timing;

  async function save() {
    if (enabled && !schedule.enabled && !(await confirm({ title: `Turn On "${titleCase(def.name)}"?`, body: "It starts going out with the next daily run.", confirmLabel: "Turn On" }))) return;
    setBusy(true);
    setNotice(null);
    const res = await fetch(`/api/admin/emails/${def.key}/schedule`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled, timing }) }).catch(() => Response.error());
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setNotice({ ok: false, text: d.error || "Couldn't save." });
    setNotice({ ok: true, text: enabled ? "Saved. This reminder is on." : "Saved. This reminder is off." });
    setTiming((t) => t.replace(/\s+/g, " ").trim()); // as the server stores it
    onSaved();
  }

  return (
    <div className="card stack" style={{ gap: 12 }}>
      {dialog}
      <div className="row-wrap" style={{ justifyContent: "space-between" }}>
        <b>Reminder Timing</b>
        {schedule.enabled ? <span className="badge badge-success">On</span> : <span className="badge">Off</span>}
      </div>
      <span className="text-secondary" style={{ fontSize: 14 }}>
        Sent by the daily run (once a day). {def.schedule!.when} Nobody gets the same reminder twice, and it&apos;s never sent more than a week late.
      </span>
      <label className="row" style={{ gap: 8 }}>
        <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
        <span>Send this reminder</span>
      </label>
      <div className="field">
        <label className="field-label" htmlFor="email-timing">When</label>
        <input id="email-timing" className="input" value={timing} maxLength={120} onChange={(e) => setTiming(e.target.value)} placeholder={def.schedule!.timing} />
        <span className="text-muted" style={parsed.error ? { color: "var(--danger)" } : undefined}>
          {parsed.error || `${parsed.hours.length === 1 ? "One email" : `${parsed.hours.length} emails`}: ${parsed.hours.map(waitLabel).join(", then ")} after the start. Standard: ${def.schedule!.timing}.`}
        </span>
      </div>
      {notice && <div role="status" className={`alert ${notice.ok ? "alert-success" : "alert-danger"}`}>{notice.text}</div>}
      <div className="row-wrap">
        <button type="button" className="btn btn-primary" disabled={busy || !!parsed.error || !dirty} onClick={save}>{busy ? "Saving…" : "Save Timing"}</button>
        <Link href="/admin/outbox" className="btn btn-ghost">See Who&apos;s Due</Link>
        {schedule.updatedAt && <span className="text-muted">Changed {fmtDateTime(schedule.updatedAt)}{schedule.updatedBy ? ` by ${schedule.updatedBy}` : ""}</span>}
      </div>
    </div>
  );
}

// What the editor puts in when a variable is clicked.
function snippet(v: EmailVar, inSubject: boolean) {
  if (inSubject) return `{{${v.name}}}`;
  if (v.kind === "link") return `[Link text]({{${v.name}}})`;
  if (v.kind === "block") return `\n\n{{${v.name}}}\n\n`;
  return `{{${v.name}}}`;
}

// Admin -> Emails -> one email: edit the subject and text, live preview
// with sample data, save, reset to the standard wording, send a test.
export default function EditEmailPage(props: { params: Promise<{ key: string }> }) {
  const params = use(props.params);
  const { data: session, status } = useSession();
  const isAdmin = (session?.user as any)?.role === "ADMIN";
  const [def, setDef] = useState<EmailDef | null>(null);
  const [saved, setSaved] = useState<Saved>(null);
  const [schedule, setSchedule] = useState<Schedule>(null);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState<"" | "save" | "reset" | "test">("");
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const { confirm, dialog } = useConfirm();
  const subjectRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const lastField = useRef<"subject" | "body">("body");

  const load = useCallback(() => {
    fetch(`/api/admin/emails/${encodeURIComponent(params.key)}`)
      .then((r) => r.json())
      .then((d) => {
        if (!d.def) return setLoadError(d.error || "Couldn't load this email.");
        setDef(d.def);
        setSaved(d.saved);
        setSchedule(d.schedule ?? null);
        setSubject(d.saved?.subject ?? d.def.subject);
        setBody(d.saved?.body ?? d.def.body);
      })
      .catch(() => setLoadError("Couldn't load this email."));
  }, [params.key]);

  useEffect(() => {
    if (isAdmin) load();
  }, [isAdmin, load]);

  // After a save: what's stored now, without touching what's in the boxes
  // (unless it's still exactly what was sent).
  async function refresh(sent?: { subject: string; body: string }) {
    const d = await fetch(`/api/admin/emails/${encodeURIComponent(params.key)}`).then((r) => r.json()).catch(() => ({}));
    if (!d.def) return;
    setSaved(d.saved);
    setSchedule(d.schedule ?? null);
    if (!sent) return;
    const now = d.saved ?? d.def;
    setSubject((v) => (v === sent.subject ? now.subject : v));
    setBody((v) => (v === sent.body ? now.body : v));
  }

  const errors = useMemo(() => (def ? validateTemplate(def, { subject, body }) : []), [def, subject, body]);
  const preview = useMemo(() => (def ? renderEmail(def, { subject, body }, sampleValues(def)) : null), [def, subject, body]);
  const current = saved ?? (def ? { subject: def.subject, body: def.body } : null);
  const dirty = !!current && (subject !== current.subject || body !== current.body);
  useUnsavedWarning(dirty, confirm);
  const isDefault = !!def && subject.trim() === def.subject && body.trim() === def.body;

  if (status === "loading") return <div className="page"><LoadingBlock lines={6} /></div>;
  if (!isAdmin) return <div className="page-narrow"><div className="alert alert-danger">Admin access required.</div></div>;
  if (loadError) return <div className="page-narrow stack"><Link href="/admin/emails" className="text-secondary">← Emails</Link><div className="alert alert-danger">{loadError}</div></div>;
  if (!def || !preview) return <div className="page"><LoadingBlock lines={6} /></div>;

  function insert(v: EmailVar) {
    const inSubject = lastField.current === "subject";
    if (inSubject && v.kind && v.kind !== "text") return setNotice({ ok: false, text: `{{${v.name}}} can only go in the body.` });
    const el = inSubject ? subjectRef.current : bodyRef.current;
    const value = inSubject ? subject : body;
    const text = snippet(v, inSubject);
    const start = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? value.length;
    const next = value.slice(0, start) + text + value.slice(end);
    (inSubject ? setSubject : setBody)(next);
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      el.setSelectionRange(start + text.length, start + text.length);
    });
  }

  async function save() {
    setBusy("save");
    setNotice(null);
    const res = await fetch(`/api/admin/emails/${def!.key}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ subject, body }) }).catch(() => Response.error());
    const d = await res.json().catch(() => ({}));
    setBusy("");
    if (!res.ok) return setNotice({ ok: false, text: d.error || "Couldn't save." });
    setNotice({ ok: true, text: isDefault ? "Saved. This email uses the standard wording." : "Saved. Emails sent from now on use this wording." });
    setSaved((s) => ({ subject, body, updatedAt: new Date().toISOString(), updatedBy: s?.updatedBy ?? null }));
    refresh({ subject, body });
  }

  async function reset() {
    if (!(await confirm({ title: "Go Back to the Standard Wording for This Email?", body: "Your edited version will be deleted.", confirmLabel: "Use Standard Wording", danger: true }))) return;
    setBusy("reset");
    setNotice(null);
    const res = await fetch(`/api/admin/emails/${def!.key}`, { method: "DELETE" }).catch(() => Response.error());
    const d = await res.json().catch(() => ({}));
    setBusy("");
    if (!res.ok) return setNotice({ ok: false, text: d.error || "Couldn't reset." });
    setNotice({ ok: true, text: "Back to the standard wording." });
    setSaved(null);
    setSubject(def!.subject);
    setBody(def!.body);
    refresh();
  }

  async function sendTest() {
    setBusy("test");
    setNotice(null);
    const res = await fetch(`/api/admin/emails/${def!.key}/test`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ subject, body }) }).catch(() => Response.error());
    const d = await res.json().catch(() => ({}));
    setBusy("");
    if (!res.ok) return setNotice({ ok: false, text: d.error || "Couldn't send the test." });
    setNotice({ ok: true, text: `Test sent to ${d.to}, with sample data and "[Test]" in the subject.` });
  }

  const previewDoc = `<!doctype html><html><head><meta charset="utf-8"><base target="_blank"><style>body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.5;color:#222;margin:16px;}a{color:#5536D6;}</style></head><body>${preview.html}</body></html>`;

  return (
    <div className="page stack-lg" style={{ gap: 28 }}>
      {dialog}
      <div className="stack-sm">
        <PageHeader back={{ href: "/admin/emails", label: "Emails" }} title={titleCase(def.name)} lede={def.description} />
        <div className="row-wrap">
          <span className="badge">To: {GROUP_LABELS[def.group]}</span>
          {saved ? <span className="badge badge-brand">Edited {fmtDateTime(saved.updatedAt)}{saved.updatedBy ? ` By ${saved.updatedBy}` : ""}</span> : <span className="badge">Standard Wording</span>}
          {dirty && <span className="badge badge-warning">Unsaved Changes</span>}
        </div>
      </div>

      {def.required?.length ? (
        <div className="alert alert-blue">
          {def.required.includes("stopLink") ? "This email must keep its unsubscribe link." : "This is a security email."} You can change the wording, but it must keep {def.required.map((r) => `{{${r}}}`).join(", ")}, or it won&apos;t work.
        </div>
      ) : null}
      {notice && <div role="status" className={`alert ${notice.ok ? "alert-success" : "alert-danger"}`}>{notice.text}</div>}

      {def.schedule && schedule && <ReminderSettings key={def.key} def={def} schedule={schedule} onSaved={() => refresh()} />}

      <div className="grid-2" style={{ alignItems: "start" }}>
        <section className="stack">
          <div className="field">
            <label className="field-label" htmlFor="email-subject">Subject</label>
            <input
              id="email-subject"
              ref={subjectRef}
              className="input"
              value={subject}
              maxLength={300}
              onFocus={() => (lastField.current = "subject")}
              onChange={(e) => setSubject(e.target.value.replace(/[\r\n]+/g, " "))}
            />
          </div>
          <div className="field">
            <label className="field-label" htmlFor="email-body">Text</label>
            <textarea
              id="email-body"
              ref={bodyRef}
              className="input"
              style={{ minHeight: 360, fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: 13.5, lineHeight: 1.55 }}
              value={body}
              onFocus={() => (lastField.current = "body")}
              onChange={(e) => setBody(e.target.value)}
            />
          </div>

          {errors.length > 0 && (
            <div className="alert alert-danger stack-sm" style={{ gap: 4 }}>
              {errors.map((e) => <div key={e}>{e}</div>)}
            </div>
          )}

          <div className="row-wrap">
            <button className="btn btn-primary" disabled={!!busy || errors.length > 0 || !dirty} onClick={save}>{busy === "save" ? "Saving…" : "Save"}</button>
            <button className="btn" disabled={!!busy || errors.length > 0} onClick={sendTest}>{busy === "test" ? "Sending…" : "Send Test to Me"}</button>
            {saved && <button className="btn btn-ghost" disabled={!!busy} onClick={reset}>{busy === "reset" ? "Resetting…" : "Reset to Standard Wording"}</button>}
            {dirty && <button className="btn btn-ghost" disabled={!!busy} onClick={() => { setSubject(current!.subject); setBody(current!.body); }}>Undo Changes</button>}
          </div>
          <span className="text-muted">The test goes only to your own email address, with sample data. Save is what changes real emails.</span>

          <div className="card stack-sm">
            <b>Variables</b>
            <span className="text-secondary" style={{ fontSize: 14 }}>Click one to put it where your cursor is. Each is filled in with the real details when the email is sent.</span>
            <div className="stack-sm" style={{ gap: 6 }}>
              {def.vars.map((v) => (
                <div key={v.name} className="row" style={{ alignItems: "flex-start", gap: 10 }}>
                  <button type="button" className="btn btn-sm" style={{ fontFamily: "ui-monospace, Menlo, monospace", fontSize: 12.5, whiteSpace: "nowrap" }} onClick={() => insert(v)}>
                    {`{{${v.name}}}`}
                  </button>
                  <span className="small" style={{ paddingTop: 6 }}>
                    {v.label}
                    {v.kind === "link" ? " (a link)" : v.kind === "block" ? " (a section: own paragraph)" : ""}
                    {def.required?.includes(v.name) ? <b> · required</b> : null}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="card card-tint stack-sm small">
            <b>Formatting</b>
            <span>Leave a blank line between paragraphs. Press Enter once for a line break.</span>
            <span><code>**bold**</code> makes text bold.</span>
            <span><code>[link text]({"{{orderLink}}"})</code> makes a link. <code>[[Button text]]({"{{orderLink}}"})</code> makes a purple button.</span>
            <span>Start a paragraph with <code>&gt; </code> for grey text, <code>&gt;&gt; </code> for small print, <code>## </code> for large text or <code># </code> for very large text.</span>
            <span>A line with an optional detail (like a due date) is left out when there isn&apos;t one. HTML isn&apos;t allowed: it shows as typed.</span>
          </div>
        </section>

        <section className="stack-sm" style={{ position: "sticky", top: 16 }}>
          <b>Preview with Sample Data</b>
          <div className="card" style={{ padding: 0, overflow: "hidden" }}>
            <div style={{ padding: "12px 16px", borderBottom: "1px solid var(--line)" }}>
              <span className="text-muted">Subject</span>
              <div style={{ fontWeight: 600 }}>{preview.subject || <span className="text-muted">(empty)</span>}</div>
            </div>
            <iframe title="Email preview" sandbox="allow-popups" srcDoc={previewDoc} style={{ width: "100%", height: 560, border: 0, background: "#fff" }} />
          </div>
        </section>
      </div>
    </div>
  );
}
