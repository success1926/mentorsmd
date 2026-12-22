"use client";

// Writing Room lists (/dashboard/writing): the student's folders and
// documents, or a mentor's "Student writing" (documents shared with them,
// review requests first). Data from GET /api/writing.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Modal } from "@/components/Modal";
import { Alert, EmptyState, LoadingBlock, PageHeader, PersonAvatar } from "@/components/ui";
import { fmtDateTime } from "@/lib/format";
import { postJson } from "@/lib/postJson";
import { onLive } from "@/lib/realtimeClient";
import { WRITING_FOLDERS, WRITING_KINDS, kindLabel, minutesLabel, statusLabel } from "@/lib/writingRules";

type Summary = {
  id: string; title: string; kind: string; folder: string; school: string | null; status: string; updatedAt: string;
  shares: { mentorId: string; name: string; photoUrl: string | null }[]; shared: boolean; openComments: number;
  request: { mentorId: string; estMinutes: number; note: string | null; createdAt: string } | null;
  student?: { id: string; name: string }; access?: "comment" | "read";
};
type StudentData = {
  role: "student"; docs: Summary[];
  mentors: { id: string; name: string; photoUrl: string | null; access: "comment" | "read"; minutesLeft: number; minutesPurchased: number; packages: string[] }[];
  parent: { eligible: boolean; on: boolean };
};
type MentorData = { role: "mentor"; docs: Summary[]; hoursLeft: Record<string, number> };

function badge(d: Summary, audience: "student" | "mentor") {
  const s = statusLabel(d.status, { shared: d.shared, audience });
  return <span className={`badge ${s.tone ? `badge-${s.tone}` : ""}`}>{s.text}</span>;
}

export function WritingHome() {
  const [data, setData] = useState<StudentData | MentorData | null>(null);
  const [err, setErr] = useState("");
  const load = useCallback(async () => {
    const r = await fetch("/api/writing", { cache: "no-store" }).catch(() => null);
    if (!r) return setErr("Can't reach MentorsMD. Check your connection and reload.");
    const d = await r.json().catch(() => ({}));
    if (!r.ok) setErr(d.error || "Couldn't load the Writing Room.");
    else { setData(d); setErr(""); }
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => onLive((event) => { if (event === "writing") load(); }), [load]);
  if (err && !data) return <Alert tone="danger">{err}</Alert>;
  if (!data) return <LoadingBlock cards={3} />;
  return data.role === "student" ? <StudentHome data={data} reload={load} /> : <MentorHome data={data} />;
}

function StudentHome({ data, reload }: { data: StudentData; reload: () => void }) {
  const [folder, setFolder] = useState("ALL");
  const [creating, setCreating] = useState(false);
  const schools = Array.from(new Set(data.docs.filter((d) => d.folder === "SECONDARIES" && d.school).map((d) => d.school!))).sort();
  const list = data.docs.filter((d) =>
    folder === "ALL" ? true : folder.startsWith("@") ? d.shares.some((s) => s.mentorId === folder.slice(1)) : folder.startsWith("school:") ? d.school === folder.slice(7) && d.folder === "SECONDARIES" : d.folder === folder
  );
  const n = (f: (d: Summary) => boolean) => data.docs.filter(f).length;
  const fbtn = (key: string, label: React.ReactNode, count: number, sub = false) => (
    <button key={key} className={`wr-fold${sub ? " sub" : ""}`} aria-current={folder === key} onClick={() => setFolder(key)}>{label}<span className="n">{count}</span></button>
  );
  const shareable = data.mentors.filter((m) => m.access === "comment");

  return (
    <div className="stack-lg" style={{ gap: 20 }}>
      <PageHeader
        title="Writing Room"
        lede="Write your essays here and share each one with the mentors you've booked. They highlight and comment; you do the editing. Time they spend reviewing comes out of your hours with them."
        actions={<button className="btn btn-primary" onClick={() => setCreating(true)}>+ New Document</button>}
      />
      <div className="wr-home">
        <nav className="wr-folders" aria-label="Folders">
          <h4>Folders</h4>
          {fbtn("ALL", "Everything", data.docs.length)}
          {WRITING_FOLDERS.map((f) => [
            fbtn(f.key, f.label, n((d) => d.folder === f.key)),
            ...(f.key === "SECONDARIES" ? schools.map((s) => fbtn(`school:${s}`, s, n((d) => d.folder === "SECONDARIES" && d.school === s), true)) : []),
          ])}
          {data.mentors.length > 0 && <h4>Shared With</h4>}
          {data.mentors.map((m) => fbtn(`@${m.id}`, <><PersonAvatar person={m} size={20} fontSize={9} /> {m.name.split(" ")[0]}</>, n((d) => d.shares.some((s) => s.mentorId === m.id))))}
        </nav>

        <div style={{ minWidth: 0 }}>
          {data.docs.length === 0 ? (
            <EmptyState title="Start Your First Document" action={<button className="btn btn-primary" onClick={() => setCreating(true)}>+ New Document</button>}>
              Your personal statement, activities, secondaries or notes. Paste from Word or Google Docs, or start typing.
            </EmptyState>
          ) : (
            <div className="wr-list">
              {list.length === 0 && <p className="text-muted" style={{ padding: 16 }}>Nothing here yet.</p>}
              {list.map((d) => (
                <Link key={d.id} href={`/dashboard/writing/${d.id}`} className="wr-row">
                  <span className="t">{d.title}</span>
                  <span className="m">
                    {kindLabel(d.kind)}{d.school ? ` · ${d.school}` : ""} · edited {fmtDateTime(d.updatedAt)}
                    {d.openComments ? ` · ${d.openComments} open comment${d.openComments === 1 ? "" : "s"}` : ""}
                  </span>
                  <span className="r">
                    <span className="wr-stack">{d.shares.map((s) => <PersonAvatar key={s.mentorId} person={{ id: s.mentorId, name: s.name, photoUrl: s.photoUrl }} size={24} fontSize={9} />)}</span>
                    {badge(d, "student")}
                  </span>
                </Link>
              ))}
            </div>
          )}
        </div>

        <div className="wr-side">
          {data.mentors.length === 0 && (
            <div className="card stack-sm" style={{ padding: 16 }}>
              <b>No Mentors to Share with Yet</b>
              <span className="small text-muted">Once you book hours with a mentor, you can share documents with them here.</span>
              <Link href="/mentors" className="btn btn-sm">Find a Mentor</Link>
            </div>
          )}
          {data.mentors.map((m) => (
            <div key={m.id} className="card" style={{ padding: 16 }}>
              <div className="row" style={{ gap: 10 }}>
                <PersonAvatar person={m} size={34} />
                <div className="grow" style={{ minWidth: 0 }}><b>{m.name}</b><div className="small text-muted">{m.access === "comment" ? m.packages.join(", ") : "Package ended (can read for a few more days)"}</div></div>
              </div>
              {m.access === "comment" && (
                <>
                  <div className="wr-meter"><i style={{ width: `${m.minutesPurchased ? Math.round(((m.minutesPurchased - m.minutesLeft) / m.minutesPurchased) * 100) : 0}%` }} /></div>
                  <div className="small text-muted">{minutesLabel(m.minutesLeft)} left of {minutesLabel(m.minutesPurchased)}</div>
                </>
              )}
            </div>
          ))}
          {data.parent.eligible && <ParentSwitch on={data.parent.on} reload={reload} />}
        </div>
      </div>
      {creating && <NewDocModal onClose={() => setCreating(false)} canShare={shareable.length > 0} />}
    </div>
  );
}

function ParentSwitch({ on, reload }: { on: boolean; reload: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <div className="card stack-sm" style={{ padding: 16 }}>
      <b>Parent Access</b>
      <span className="small text-muted">Let the parent who gave consent read your writing and your mentors&apos; comments on their parent page. They can&apos;t edit or comment, and documents only you can see stay hidden.</span>
      <label className="row" style={{ gap: 8 }}>
        <input type="checkbox" checked={on} disabled={busy} onChange={async (e) => { const next = e.target.checked; setBusy(true); setError(""); const { ok, data } = await postJson("/api/me/writing-parent", { on: next }, "PATCH"); setBusy(false); if (ok) reload(); else setError(data.error || "Couldn't save. Please try again."); }} />
        <span className="small">Let my parent read my writing</span>
      </label>
      {error && <Alert tone="danger" className="small">{error}</Alert>}
    </div>
  );
}

function NewDocModal({ onClose }: { onClose: () => void; canShare: boolean }) {
  const router = useRouter();
  const [kind, setKind] = useState<string>("PERSONAL_STATEMENT");
  const k = WRITING_KINDS.find((x) => x.key === kind)!;
  const [title, setTitle] = useState<string>(k.label);
  const [school, setSchool] = useState("");
  const [limit, setLimit] = useState(k.limit ? String(k.limit) : "");
  const [unit, setUnit] = useState<string>(k.unit || "CHARS");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  function pickKind(v: string) {
    const nk = WRITING_KINDS.find((x) => x.key === v)!;
    setKind(v);
    setLimit(nk.limit ? String(nk.limit) : "");
    setUnit(nk.unit || "CHARS");
    if (!title || WRITING_KINDS.some((x) => x.label === title)) setTitle(nk.key === "SECONDARY" ? "" : nk.label);
  }
  async function create() {
    setBusy(true);
    setError("");
    const { ok, data: d } = await postJson("/api/writing", { title: kind === "SECONDARY" && school && !title ? `${school} Essay` : title, kind, school, limitCount: limit ? Number(limit) : null, limitUnit: unit });
    setBusy(false);
    if (!ok) return setError(d.error || "Couldn't create it.");
    router.push(`/dashboard/writing/${d.id}`);
  }
  return (
    <Modal open onClose={onClose} label="New document">
      <div className="stack-sm">
        <h2 className="modal-title">New Document</h2>
        <label className="small" htmlFor="nd-kind"><b>What Is It?</b></label>
        <select id="nd-kind" className="input" value={kind} onChange={(e) => pickKind(e.target.value)}>
          {WRITING_KINDS.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
        </select>
        {kind === "SECONDARY" && (<><label className="small" htmlFor="nd-school"><b>School</b></label><input id="nd-school" className="input" maxLength={80} placeholder="e.g. Georgetown" value={school} onChange={(e) => setSchool(e.target.value)} /></>)}
        <label className="small" htmlFor="nd-title"><b>Title</b></label>
        <input id="nd-title" className="input" maxLength={120} placeholder={kind === "SECONDARY" ? "e.g. Diversity essay" : ""} value={title} onChange={(e) => setTitle(e.target.value)} />
        <label className="small" htmlFor="nd-limit"><b>Limit</b> <span className="text-muted">(optional; the count turns red when you go over)</span></label>
        <div className="row" style={{ gap: 8 }}>
          <input id="nd-limit" className="input" inputMode="numeric" style={{ maxWidth: 140 }} value={limit} onChange={(e) => setLimit(e.target.value.replace(/\D/g, ""))} />
          <select className="input" aria-label="Limit unit" value={unit} onChange={(e) => setUnit(e.target.value)}><option value="CHARS">Characters</option><option value="WORDS">Words</option></select>
        </div>
        {error && <Alert tone="danger">{error}</Alert>}
        <div className="row" style={{ justifyContent: "flex-end", gap: 8, marginTop: 12 }}>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={busy || (!title.trim() && !school.trim())} onClick={create}>{busy ? "Creating…" : "Create"}</button>
        </div>
      </div>
    </Modal>
  );
}

function MentorHome({ data }: { data: MentorData }) {
  const [tab, setTab] = useState<"asked" | "all">(data.docs.some((d) => d.request) ? "asked" : "all");
  const asked = data.docs.filter((d) => d.request);
  const list = tab === "asked" ? asked : data.docs;
  return (
    <div className="stack-lg" style={{ gap: 20 }}>
      <PageHeader title="Student Writing" lede="Documents your students shared with you. Highlight words to comment; you can't edit their writing. Log your time when you send it back, and it comes out of the student's hours." />
      <div className="wr-tabs" role="group" aria-label="Show">
        <button className="wr-tab" aria-pressed={tab === "asked"} onClick={() => setTab("asked")}>Asked to Review ({asked.length})</button>
        <button className="wr-tab" aria-pressed={tab === "all"} onClick={() => setTab("all")}>All Shared with Me ({data.docs.length})</button>
      </div>
      {list.length === 0 ? (
        <EmptyState title={tab === "asked" ? "No One Is Waiting on You" : "Nothing Shared with You Yet"}>
          {tab === "asked" ? "When a student asks you to review something, it shows up here and you get an email." : "Students with an active package can share their essays with you from their Writing Room."}
        </EmptyState>
      ) : (
        <div className="wr-list">
          {list.map((d) => (
            <Link key={d.id} href={`/dashboard/writing/${d.id}`} className="wr-row">
              <span className="t">{d.title} <span className="small text-muted" style={{ fontWeight: 400, whiteSpace: "nowrap" }}>· {d.student?.name}</span></span>
              <span className="m">
                {kindLabel(d.kind)} · edited {fmtDateTime(d.updatedAt)}
                {d.request ? ` · asked ${fmtDateTime(d.request.createdAt)} · about ${minutesLabel(d.request.estMinutes)}` : ""}
                {d.access === "read" ? " · read-only (package ended)" : ` · ${minutesLabel(data.hoursLeft[d.student?.id || ""] || 0)} left`}
              </span>
              {d.request?.note && <blockquote>&ldquo;{d.request.note}&rdquo;</blockquote>}
              <span className="r">{badge(d, "mentor")}</span>
            </Link>
          ))}
        </div>
      )}
      <p className="small text-muted">You only see documents a student shares with you, and only your own comments. Other mentors&apos; advice stays between them and the student.</p>
    </div>
  );
}
