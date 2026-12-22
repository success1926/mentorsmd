"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useAdminCan } from "@/components/admin/AdminShell";
import { useConfirm } from "@/components/ConfirmDialog";
import { CopyLink } from "@/components/admin/CopyLink";
import { RowTitle } from "@/components/admin/RowTitle";
import { Collapsible, EmptyState, LoadingBlock, PageHeader } from "@/components/ui";
import { LoadFailed } from "@/components/LoadFailed";
import { fmtDateTime, fmtDay } from "@/lib/format";
import {
  APPLICATION_STATUS_LABEL,
  LEAD_KIND_LABEL,
  LEAD_STATUSES,
  NOTE_MAX,
  contactTopicLabel,
  leadStatusLabel,
  type LeadKind,
} from "@/lib/leadOptions";
import { labelFor, SERVICES } from "@/lib/options";
import { applicationSchool } from "@/lib/applicationRules";

// Admin -> Leads: mentor applications, contact messages and waitlist
// signups. Each lead has a stage (New / In progress / Done), who on the
// team it's assigned to, and internal notes. Mentor applications keep
// their Invite / Decline buttons; their stage follows from those (see
// applicationStage in lib/leadOptions.ts).

type Note = { id: string; body: string; createdAt: string; author: { id: string; name: string } | null };
type Row = {
  id: string;
  kind: LeadKind;
  stage: string;
  status: string;
  email: string;
  name: string | null;
  createdAt: string;
  assignedToId: string | null;
  assignedTo: { id: string; name: string } | null;
  notes: Note[];
  // applications
  phone?: string;
  medicalSchool?: string;
  undergradSchool?: string | null;
  trainingStage?: string | null;
  residency?: string | null;
  blurb?: string;
  resumeUrl?: string;
  resumeName?: string;
  decidedAt?: string | null;
  inviteAgain?: boolean; // invited, but the invite was cancelled or ran out
  // contact / waitlist
  topic?: string | null;
  message?: string | null;
  service?: string | null;
  applyYear?: string | null;
  source?: string | null;
  notifiedAt?: string | null;
};
type Data = { rows: Row[]; admins: { id: string; name: string }[]; me: string; counts: Record<LeadKind, number>; toNotify: number };

const isKind = (v: string | null): v is LeadKind => v === "APPLICATION" || v === "CONTACT" || v === "WAITLIST";
const stageBadge: Record<string, string> = { NEW: "badge badge-brand", IN_PROGRESS: "badge badge-warning", DONE: "badge" };
// `link`: a mentor invite link to copy, when its email failed.
type Notice = { ok: boolean; text: string; link?: string } | null;

export function LeadsInbox() {
  const canApps = useAdminCan("applications");
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const kinds: LeadKind[] = canApps ? ["APPLICATION", "CONTACT", "WAITLIST"] : ["CONTACT", "WAITLIST"];
  const asked = sp.get("tab");
  const tab: LeadKind = isKind(asked) && kinds.includes(asked) ? asked : kinds[0];
  const openId = sp.get("open");

  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState<Notice>(null);
  const [stage, setStage] = useState("");
  const [who, setWho] = useState("");
  const [q, setQ] = useState("");

  // Only the newest request counts, so switching tabs quickly can't show
  // one tab's leads under another.
  const latest = useRef(0);
  const load = useCallback(() => {
    const n = ++latest.current;
    setError("");
    fetch(`/api/admin/leads?kind=${tab}`)
      .then((r) => r.json())
      .then((d) => {
        if (n !== latest.current) return;
        if (d.rows) setData(d);
        else setError(d.error || "Couldn't load the leads.");
      })
      .catch(() => n === latest.current && setError("Couldn't load the leads. Check your connection and try again."));
  }, [tab]);
  // After a change: the lists, and the count in the menu.
  const changed = () => {
    load();
    router.refresh();
  };
  useEffect(() => {
    setData(null);
    load();
  }, [load]);

  // Opened from a link (?open=<id>, e.g. the admin search box): scroll to it.
  const scrolledTo = useRef<string | null>(null);
  useEffect(() => {
    if (!data || !openId || scrolledTo.current === openId) return;
    scrolledTo.current = openId;
    document.getElementById(`lead-${openId}`)?.scrollIntoView({ block: "start" });
  }, [data, openId]);

  function pickTab(k: LeadKind) {
    setNotice(null);
    router.replace(`${pathname}?tab=${k}`, { scroll: false });
  }

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (data?.rows || []).filter((r) => {
      if (stage && r.stage !== stage) return false;
      if (who === "me" && r.assignedToId !== data?.me) return false;
      if (who === "none" && r.assignedToId) return false;
      if (who && who !== "me" && who !== "none" && r.assignedToId !== who) return false;
      if (needle && ![r.name, r.email, r.message, r.medicalSchool, r.undergradSchool].some((v) => v && v.toLowerCase().includes(needle))) return false;
      return true;
    });
  }, [data, stage, who, q]);

  // How many in this tab are at each stage (for the Status filter).
  const stageCounts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const r of data?.rows || []) c[r.stage] = (c[r.stage] || 0) + 1;
    return c;
  }, [data]);
  const filtered = !!(stage || who || q.trim());
  const clearFilters = () => {
    setStage("");
    setWho("");
    setQ("");
  };

  // Update one row in place after a change, without reloading the list. A
  // new status also moves the "New" count on the tab and in the menu.
  const patchRow = (row: Row, change: Partial<Row>) => {
    setData((d) => {
      if (!d) return d;
      const was = d.rows.find((r) => r.id === row.id)?.stage;
      const diff = change.stage ? Number(change.stage === "NEW") - Number(was === "NEW") : 0;
      return {
        ...d,
        rows: d.rows.map((r) => (r.id === row.id ? { ...r, ...change } : r)),
        counts: diff ? { ...d.counts, [row.kind]: Math.max(0, d.counts[row.kind] + diff) } : d.counts,
      };
    });
    if (change.stage) router.refresh();
  };

  return (
    <div className="page stack-lg" style={{ gap: 28 }}>
      <PageHeader title="Leads" lede="Mentor applications, messages from the Contact page and waitlist signups. Assign each one to someone on the team, keep notes, and mark it done." />

      <div className="tabs" role="tablist" aria-label="Leads">
        {kinds.map((k) => (
          <button key={k} type="button" role="tab" className="tab" aria-selected={tab === k} onClick={() => pickTab(k)}>
            {LEAD_KIND_LABEL[k]}
            {data && data.counts[k] > 0 && <span className="tab-count" title="New">{data.counts[k]} New</span>}
          </button>
        ))}
      </div>

      {notice && (
        <div role="status" className={`alert ${notice.ok ? "alert-success" : "alert-danger"}`}>
          {notice.text}
          {notice.link && <CopyLink link={notice.link} />}
        </div>
      )}
      {error && <LoadFailed text={error} onRetry={load} />}

      {tab === "WAITLIST" && data && <NotifyWaitlist toNotify={data.toNotify} onDone={changed} setNotice={setNotice} />}

      <div className="ins-filters">
        <div className="field">
          <label className="field-label" htmlFor="lead-stage">Status</label>
          <select id="lead-stage" className="input" value={stage} onChange={(e) => setStage(e.target.value)}>
            <option value="">All{data ? ` (${data.rows.length})` : ""}</option>
            {LEAD_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}{data ? ` (${stageCounts[s.value] || 0})` : ""}</option>)}
          </select>
        </div>
        <div className="field">
          <label className="field-label" htmlFor="lead-who">Assigned To</label>
          <select id="lead-who" className="input" value={who} onChange={(e) => setWho(e.target.value)}>
            <option value="">Anyone</option>
            <option value="me">Me</option>
            <option value="none">Nobody Yet</option>
            {(data?.admins || []).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </div>
        <div className="field">
          <label className="field-label" htmlFor="lead-q">Search</label>
          <input id="lead-q" className="input" type="search" placeholder="Name, email or text" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <a className="btn btn-sm" href={`/api/admin/leads/export?kind=${tab}`} style={{ marginLeft: "auto" }}>Download CSV</a>
      </div>

      {tab === "APPLICATION" && (
        <p className="text-muted small">Pending applications are New until someone is assigned (then In Progress). Invite or Decline marks them Done; Decline sends no email.</p>
      )}

      {!data && !error && <LoadingBlock lines={5} title={false} />}
      {data && rows.length === 0 &&
        (filtered && data.rows.length > 0 ? (
          <EmptyState action={<button type="button" className="btn btn-sm" onClick={clearFilters}>Clear Filters</button>}>
            No {LEAD_KIND_LABEL[tab].toLowerCase()} match these filters.
          </EmptyState>
        ) : (
          <EmptyState>Nothing here yet.</EmptyState>
        ))}
      {data && rows.length > 0 && (
        <div className="card" style={{ padding: "4px 20px" }}>
          {rows.map((r) => (
            <LeadRow key={r.id} row={r} admins={data.admins} defaultOpen={r.id === openId} onChange={(c) => patchRow(r, c)} reload={changed} setNotice={setNotice} />
          ))}
        </div>
      )}
      {data && data.rows.length >= 500 && <p className="text-muted small">Showing the newest 500. Download the CSV for the full list.</p>}
    </div>
  );
}

function LeadRow({
  row: r,
  admins,
  defaultOpen,
  onChange,
  reload,
  setNotice,
}: {
  row: Row;
  admins: { id: string; name: string }[];
  defaultOpen: boolean;
  onChange: (c: Partial<Row>) => void;
  reload: () => void;
  setNotice: (n: Notice) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const { confirm, dialog } = useConfirm();
  const canInvite = useAdminCan("mentors");
  const title = r.kind === "WAITLIST" ? r.email : r.name || r.email;
  const sub =
    r.kind === "APPLICATION"
      ? [applicationSchool(r), r.residency, `applied ${fmtDay(r.createdAt)}`].filter(Boolean).join(" · ")
      : r.kind === "CONTACT"
        ? `${contactTopicLabel(r.topic)} · ${fmtDay(r.createdAt)}`
        : [r.service ? labelFor(SERVICES, r.service) : null, r.applyYear ? `applying ${r.applyYear}` : null, `signed up ${fmtDay(r.createdAt)}`].filter(Boolean).join(" · ");

  async function update(change: { status?: string; assignedToId?: string | null }) {
    setBusy(true);
    const res = await fetch(`/api/admin/leads/${r.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: r.kind, ...change }),
    }).catch(() => Response.error());
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setNotice({ ok: false, text: d.error || "That didn't work." });
    if (r.kind === "APPLICATION") reload();
    else {
      const assignedTo = change.assignedToId !== undefined ? admins.find((a) => a.id === change.assignedToId) || null : r.assignedTo;
      onChange({ ...change, ...(change.status ? { stage: change.status } : {}), assignedTo });
    }
  }

  async function addNote() {
    if (!note.trim()) return;
    setBusy(true);
    const res = await fetch(`/api/admin/leads/${r.id}/notes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: r.kind, body: note }),
    }).catch(() => Response.error());
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setNotice({ ok: false, text: d.error || "Couldn't save the note." });
    setNote("");
    onChange({ notes: [...r.notes, d.note] });
  }

  // The existing mentor application actions (same API as before).
  async function appAction(action: "invite" | "decline" | "reopen") {
    if (action === "invite" && !(await confirm({ title: `Send a Mentor Invite to ${r.email}?`, body: "They get a one-time link to join (valid 7 days).", confirmLabel: "Send Invite" }))) return;
    if (action === "decline" && !(await confirm({ title: `Decline ${r.name}'s Application?`, body: "No email is sent. You can move it back to pending later.", confirmLabel: "Decline", danger: true }))) return;
    setBusy(true);
    const res = await fetch(`/api/admin/applications/${r.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    }).catch(() => Response.error());
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) setNotice({ ok: false, text: d.error || "That didn't work." });
    else if (action === "invite") {
      setNotice(d.emailSent === false ? { ok: false, text: d.warning || "Invite created but the email failed. Use Resend on the Mentors page.", link: d.link } : { ok: true, text: `Invite sent to ${r.email}.` });
    }
    reload();
  }

  return (
    <Collapsible
      id={`lead-${r.id}`}
      variant="row"
      className="adm-row"
      defaultOpen={defaultOpen}
      title={<RowTitle title={title} sub={sub} />}
      meta={
        <>
          {r.assignedTo && <span className="badge">{r.assignedTo.name}</span>}
          {r.notes.length > 0 && <span className="badge">{r.notes.length} Note{r.notes.length === 1 ? "" : "s"}</span>}
          {r.kind === "APPLICATION" && r.status !== "PENDING" && (
            <span className={r.status === "INVITED" ? "badge badge-success" : "badge"}>
              {APPLICATION_STATUS_LABEL[r.status]}{r.decidedAt ? ` ${fmtDay(r.decidedAt)}` : ""}
            </span>
          )}
          {r.kind === "WAITLIST" && r.notifiedAt && <span className="badge badge-success">Emailed {fmtDay(r.notifiedAt)}</span>}
          <span className={stageBadge[r.stage] || "badge"}>{leadStatusLabel(r.stage)}</span>
        </>
      }
    >
      <div className="stack-sm small" style={{ gap: 12 }}>
        {dialog}
        <span>
          <b>Email:</b> <a className="link" href={`mailto:${r.email}`}>{r.email}</a>
          {r.phone && <> · <b>Phone:</b> {r.phone}</>}
        </span>
        {r.kind === "APPLICATION" && r.blurb && <p className="text-secondary" style={{ whiteSpace: "pre-wrap", lineHeight: 1.6 }}>{r.blurb}</p>}
        {r.kind === "CONTACT" && r.message && <p className="text-secondary" style={{ whiteSpace: "pre-wrap", lineHeight: 1.6, overflowWrap: "anywhere" }}>{r.message}</p>}
        {r.kind === "WAITLIST" && (
          <span className="text-secondary">
            Needs help with: {r.service ? labelFor(SERVICES, r.service) : "not sure yet"} · Applying in: {r.applyYear || "not sure yet"}
            {r.source ? ` · Signed up on the ${r.source} page` : ""}
          </span>
        )}

        {r.kind === "APPLICATION" && (
          <div className="row-wrap">
            <a href={`/api/admin/applications/${r.id}/resume`} target="_blank" rel="noopener noreferrer" className="btn btn-sm">Download Resume</a>
            {canInvite && (r.status !== "INVITED" || r.inviteAgain) && <button className="btn btn-sm btn-primary" disabled={busy} onClick={() => appAction("invite")}>{r.inviteAgain ? "Invite Again" : "Invite"}</button>}
            {r.status === "PENDING" && <button className="btn btn-sm btn-danger" disabled={busy} onClick={() => appAction("decline")}>Decline</button>}
            {(r.status === "DECLINED" || r.inviteAgain) && <button className="btn btn-sm" disabled={busy} onClick={() => appAction("reopen")}>Move Back to Pending</button>}
            {r.inviteAgain && <span className="text-muted">Their invite was cancelled or ran out.</span>}
            {!canInvite && r.status !== "INVITED" && <span className="text-muted">Sending invites needs the Mentor Invites part of Admin.</span>}
          </div>
        )}

        <div className="row-wrap" style={{ gap: 16, alignItems: "flex-end" }}>
          {r.kind !== "APPLICATION" && (
            <label className="field" style={{ margin: 0, minWidth: 160 }}>
              <span className="field-label">Status</span>
              <select className="input" value={r.status} disabled={busy} onChange={(e) => update({ status: e.target.value })}>
                {LEAD_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
            </label>
          )}
          <label className="field" style={{ margin: 0, minWidth: 200 }}>
            <span className="field-label">Assigned To</span>
            <select className="input" value={r.assignedToId || ""} disabled={busy} onChange={(e) => update({ assignedToId: e.target.value || null })}>
              <option value="">Nobody Yet</option>
              {r.assignedTo && !admins.some((a) => a.id === r.assignedTo!.id) && <option value={r.assignedTo.id}>{r.assignedTo.name} (No Longer on the Team)</option>}
              {admins.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </label>
        </div>

        <div className="stack-sm" style={{ gap: 8 }}>
          <b>Internal Notes</b>
          {r.notes.length === 0 && <span className="text-muted">No notes yet. Only the admin team sees these.</span>}
          {r.notes.map((n) => (
            <div key={n.id} className="card card-tint" style={{ padding: "10px 14px" }}>
              <span className="text-muted">{n.author?.name || "Former team member"} · {fmtDateTime(n.createdAt)}</span>
              <p style={{ whiteSpace: "pre-wrap", lineHeight: 1.5, marginTop: 4, overflowWrap: "anywhere" }}>{n.body}</p>
            </div>
          ))}
          <textarea className="input" rows={2} maxLength={NOTE_MAX} placeholder="Add a note for the team" value={note} onChange={(e) => setNote(e.target.value)} aria-label="New note" />
          <button type="button" className="btn btn-sm" style={{ alignSelf: "flex-start" }} disabled={busy || !note.trim()} onClick={addNote}>Add Note</button>
        </div>
      </div>
    </Collapsible>
  );
}

// "Email everyone on the waitlist": confirm with the count, then send in
// small batches (one request each) until everyone has had it.
function NotifyWaitlist({ toNotify, onDone, setNotice }: { toNotify: number; onDone: () => void; setNotice: (n: Notice) => void }) {
  const [step, setStep] = useState<"idle" | "sending">("idle");
  const [progress, setProgress] = useState({ sent: 0, failed: 0 });
  const { confirm, dialog } = useConfirm();

  async function start() {
    const people = `${toNotify} ${toNotify === 1 ? "person" : "people"}`;
    if (!(await confirm({ title: `Email ${people} on the Waitlist?`, body: "It goes out in small batches (about 2 a second); keep this page open until it finishes. Each person only ever gets it once.", confirmLabel: `Send to ${toNotify}` }))) return;
    run();
  }

  async function run() {
    setStep("sending");
    setNotice(null);
    let sent = 0;
    let failed = 0;
    let after: string | null = null;
    try {
      for (let guard = 0; guard < 2000; guard++) {
        const res = await fetch("/api/admin/leads/notify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ after }),
        }).catch(() => Response.error());
        const d = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(d.error || "Sending stopped.");
        sent += d.sent;
        failed += d.failed;
        after = d.last;
        setProgress({ sent, failed });
        if (d.done) break;
      }
      setNotice({
        ok: failed === 0,
        text: `Emailed ${sent} ${sent === 1 ? "person" : "people"} on the waitlist.${failed ? ` ${failed} couldn't be sent (see Admin → Email Log); press the button again later to retry them.` : ""}`,
      });
    } catch (err) {
      setNotice({ ok: false, text: `${err instanceof Error ? err.message : "Sending stopped."} ${sent} sent so far; press the button again to email the rest.` });
    }
    setStep("idle");
    onDone();
  }

  return (
    <div className="card card-tint stack-sm">
      <b>Email Everyone on the Waitlist</b>
      {dialog}
      {step === "idle" && (
        <>
          <span className="text-secondary">
            Sends the &ldquo;Mentors are now available on MentorsMD&rdquo; email (edit it in Admin → Emails) to everyone who hasn&apos;t had it yet, with a link to /mentors and a link to leave the waitlist.
          </span>
          <button type="button" className="btn btn-primary btn-sm" style={{ alignSelf: "flex-start" }} disabled={toNotify === 0} onClick={start}>
            {toNotify === 0 ? "Everyone Has Been Emailed" : `Email ${toNotify} ${toNotify === 1 ? "person" : "people"}…`}
          </button>
        </>
      )}
      {step === "sending" && (
        <span role="status" className="text-secondary">
          Sending… {progress.sent} sent{progress.failed ? `, ${progress.failed} failed` : ""}. Keep this page open.
        </span>
      )}
    </div>
  );
}
