"use client";

import { useRef, useState } from "react";
import { Alert, PersonAvatar } from "@/components/ui";
import { firstName } from "@/lib/format";
import { ESTIMATE_OPTIONS, FILE_TYPES, LIMITS, LOG_OPTIONS, WRITING_KINDS, minutesLabel } from "@/lib/writingRules";
import { bulk, send } from "./api";
import Dialog from "./Dialog";
import { DocIcon, FolderIcon, TypeIcon } from "./icons";
import type { FilePayload, Folder, Mentor, Share } from "./types";

// The Notebook's pop-ups: new file, share, move, ask for a review, log time.

export function useRun() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  };
  return { busy, error, run };
}
function Foot({ onClose, busy, label, disabled, onClick, cancel = "Cancel" }: { onClose: () => void; busy: boolean; label: string; disabled?: boolean; onClick: () => void; cancel?: string }) {
  return (
    <>
      <button type="button" className="btn" onClick={onClose}>{cancel}</button>
      <button type="button" className="btn btn-primary" disabled={busy || disabled} onClick={onClick}>{busy ? "Saving…" : label}</button>
    </>
  );
}

const ABOUT: Record<string, string> = {
  DOC: "Notes, plans and other writing. Mentors can only comment",
  SHEET: "School lists, hours, to-dos, in rows and columns",
  ESSAY: "Your own writing. Mentors can only comment",
  FOLDER: "Keep files together",
};
const ESSAY_KINDS = WRITING_KINDS.filter((k) => ["PERSONAL_STATEMENT", "ACTIVITY", "SECONDARY", "OTHER"].includes(k.key));

export function NewDialog({ start, folder, onClose, onMade }: { start: string; folder: Folder | null; onClose: () => void; onMade: (id: string, type: string) => void }) {
  const [type, setType] = useState(start === "UPLOAD" ? "DOC" : start);
  const [name, setName] = useState("");
  const [kind, setKind] = useState("PERSONAL_STATEMENT");
  const [file, setFile] = useState<{ title: string; html: string } | null>(null);
  const { busy: running, error, run } = useRun();
  const [made, setMade] = useState(false); // stays busy while the new file opens, so Create can't make a second one
  const busy = running || made;
  const pick = useRef<HTMLInputElement>(null);
  const upload = start === "UPLOAD";
  const options = upload ? FILE_TYPES.filter((t) => t.key !== "SHEET") : [...FILE_TYPES, { key: "FOLDER", label: "Folder" }];
  const k = ESSAY_KINDS.find((x) => x.key === kind)!;
  const make = () => run(async () => {
    if (type === "FOLDER") {
      const d = await send("/api/writing/folders", { name, parentId: folder?.id ?? null });
      setMade(true);
      return onMade(d.id, type);
    }
    const essay = type === "ESSAY" ? { kind, ...(k.limit ? { limitCount: k.limit, limitUnit: k.unit } : {}) } : {};
    const d = await send("/api/writing", { title: name, type, folderId: folder?.id ?? null, ...(file ? { html: file.html } : {}), ...essay });
    setMade(true);
    onMade(d.id, type);
  });
  const read = (f: File | undefined) => f && run(async () => {
    const body = new FormData();
    body.append("file", f);
    const r = await fetch("/api/writing/read-file", { method: "POST", body }).catch(() => null);
    const d = r ? await r.json().catch(() => ({})) : {};
    if (!r?.ok) throw new Error(d.error || "Couldn't read that file. Please try again.");
    setFile(d);
    setName((was) => was || d.title);
  });
  return (
    <Dialog title={upload ? "Upload a Word File" : "New"} onClose={onClose} foot={<Foot onClose={onClose} busy={busy} label="Create" disabled={!name.trim() || (upload && !file)} onClick={make} />}>
      {upload && (
        <div className="stack-sm">
          <input ref={pick} type="file" hidden accept=".docx,.txt" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; void read(f); }} />
          <button type="button" className="btn" disabled={busy} onClick={() => pick.current?.click()}>{file ? "Choose a Different File" : "Choose a File"}</button>
          <p className="small text-muted">Word (.docx) or text (.txt), up to 4 MB. We copy the words in; pictures and special layouts don&apos;t come along.</p>
        </div>
      )}
      <div className="nb-types" role="radiogroup" aria-label="What to make">
        {options.map((o) => (
          <button key={o.key} type="button" role="radio" aria-checked={type === o.key} className="nb-type" onClick={() => setType(o.key)}>
            {o.key === "FOLDER" ? <FolderIcon size={20} /> : <TypeIcon type={o.key} size={20} />}
            <span><b>{o.label}</b><small>{ABOUT[o.key]}</small></span>
          </button>
        ))}
      </div>
      <label className="field-label" htmlFor="nb-new-name">Name</label>
      <input id="nb-new-name" className="input" maxLength={type === "FOLDER" ? LIMITS.folderName : LIMITS.title} value={name} placeholder={type === "ESSAY" ? "Personal Statement" : type === "SHEET" ? "School List" : type === "FOLDER" ? "Secondaries" : "Notes"} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && name.trim() && !busy && (!upload || file)) void make(); }} />
      {type === "ESSAY" && (
        <>
          <label className="field-label" htmlFor="nb-new-kind">What Is It For?</label>
          <select id="nb-new-kind" className="input" value={kind} onChange={(e) => setKind(e.target.value)}>
            {ESSAY_KINDS.map((x) => <option key={x.key} value={x.key}>{x.label}{x.limit ? ` (${x.limit.toLocaleString()} characters)` : ""}</option>)}
          </select>
        </>
      )}
      <p className="small text-muted">{folder ? <>Goes in <b>{folder.name}</b>. </> : null}{type === "FOLDER" ? "" : "Private until you share it."}</p>
      {error && <Alert tone="danger">{error}</Alert>}
    </Dialog>
  );
}

// Which mentors can open these files. Works for one file or several (a half-ticked box means some of them).
export function ShareDialog({ files, mentors, onClose, onDone }: { files: { id: string; title: string; type: string; notesWith: string | null; shares: Share[] }[]; mentors: Pick<Mentor, "id" | "name" | "photoUrl">[]; onClose: () => void; onDone: () => void }) {
  // Mentors whose package ended and still have it listed can be taken off.
  const old = new Map<string, { id: string; name: string; photoUrl: string | null }>();
  files.forEach((f) => f.shares.forEach((s) => { if (!mentors.some((m) => m.id === s.mentorId)) old.set(s.mentorId, { id: s.mentorId, name: s.name, photoUrl: s.photoUrl }); }));
  const start = (id: string) => { const n = files.filter((f) => f.shares.some((s) => s.mentorId === id)).length; return n === 0 ? false : n === files.length ? true : null; };
  const [on, setOn] = useState<Record<string, boolean | null>>(() => Object.fromEntries([...mentors, ...old.values()].map((m) => [m.id, start(m.id)])));
  const { busy, error, run } = useRun();
  const changed = Object.keys(on).filter((id) => on[id] !== start(id) && on[id] !== null);
  const sheets = files.some((f) => f.type === "SHEET"), notes = files.filter((f) => f.notesWith), words = files.some((f) => f.type !== "SHEET" && !f.notesWith);
  const row = (m: { id: string; name: string; photoUrl: string | null }, ended: boolean) => (
    <label key={m.id} className="nb-pick">
      <input type="checkbox" checked={on[m.id] === true} disabled={ended && start(m.id) === false} ref={(el) => { if (el) el.indeterminate = on[m.id] === null; }} onChange={(e) => setOn({ ...on, [m.id]: e.target.checked })} />
      <PersonAvatar person={m} size={32} fontSize={12} />
      <span className="grow"><b>{m.name}</b>{ended && <small>Package ended, so they can&apos;t open it</small>}{on[m.id] === null && <small>Has some of these files</small>}</span>
    </label>
  );
  return (
    <Dialog title={files.length === 1 ? `Share “${files[0].title}”` : `Share ${files.length} Files`} onClose={onClose}
      foot={<Foot onClose={onClose} busy={busy} label="Save" disabled={!changed.length} onClick={() => run(async () => { await bulk({ action: "share", files: files.map((f) => f.id), add: changed.filter((id) => on[id]), remove: changed.filter((id) => !on[id]) }); onDone(); })} />}>
      {mentors.length === 0 && old.size === 0 && <Alert tone="info">Book hours with a mentor first. Then you can share your files with them here.</Alert>}
      <div>{mentors.map((m) => row(m, false))}{[...old.values()].map((m) => row(m, true))}</div>
      <div className="small text-muted stack-sm">
        {words && <span>Mentors can comment on your essays and documents. Only you can change the words.</span>}
        {sheets && <span>Mentors you add can edit {files.length === 1 ? "this sheet" : "sheets"} with you.</span>}
        {notes.map((f) => <span key={f.id}>Only the mentor “{f.title}” was made for can write in it with you. Others can comment.</span>)}
        <span>The MentorsMD team can see every file.</span>
      </div>
      {error && <Alert tone="danger">{error}</Alert>}
    </Dialog>
  );
}

// Folders as an indented list, in order: each one, then what's inside it.
export function tree(folders: Folder[], parentId: string | null = null, depth = 0): { f: Folder; depth: number }[] {
  return folders.filter((f) => f.parentId === parentId).flatMap((f) => [{ f, depth }, ...tree(folders, f.id, depth + 1)]);
}
export function insideOf(folders: Folder[], id: string): string[] {
  return [id, ...folders.filter((f) => f.parentId === id).flatMap((f) => insideOf(folders, f.id))];
}

export function MoveDialog({ count, folders, moving = [], from, onClose, onMove }: { count: string; folders: Folder[]; moving?: string[]; from: string | null; onClose: () => void; onMove: (to: string | null) => Promise<unknown> }) {
  const [to, setTo] = useState<string | null | undefined>(undefined);
  const { busy, error, run } = useRun();
  const off = new Set(moving.flatMap((id) => insideOf(folders, id)));
  const line = (id: string | null, name: string, depth: number) => (
    <button key={id ?? "top"} type="button" role="radio" aria-checked={to === id} disabled={id === from || (id !== null && off.has(id))} className="nb-moverow" style={{ paddingLeft: 12 + depth * 22 }} onClick={() => setTo(id)}>
      <FolderIcon size={18} /> <span className="grow">{name}</span>{id === from && <small>It&apos;s here now</small>}
    </button>
  );
  return (
    <Dialog title={`Move ${count}`} onClose={onClose} foot={<Foot onClose={onClose} busy={busy} label="Move Here" disabled={to === undefined} onClick={() => run(() => onMove(to!))} />}>
      <div className="nb-movelist" role="radiogroup" aria-label="Folders">
        {line(null, "My Notebook", 0)}
        {tree(folders).map(({ f, depth }) => line(f.id, f.name, depth + 1))}
      </div>
      {error && <Alert tone="danger">{error}</Alert>}
    </Dialog>
  );
}

// "Choose what Jordan can see": every file and folder with a tick box. Ticking a folder ticks the files in it now.
export function ChooseDialog({ mentor, files, folders, onClose, onDone }: { mentor: Pick<Mentor, "id" | "name">; files: { id: string; title: string; type: string; folderId: string | null; shares: Share[] }[]; folders: Folder[]; onClose: () => void; onDone: (n: number) => void }) {
  const had = files.filter((f) => f.shares.some((s) => s.mentorId === mentor.id)).map((f) => f.id);
  const [on, setOn] = useState<Set<string>>(new Set(had));
  const { busy, error, run } = useRun();
  const first = firstName(mentor.name);
  const flip = (ids: string[], to: boolean) => { const next = new Set(on); ids.forEach((id) => (to ? next.add(id) : next.delete(id))); setOn(next); };
  const add = [...on].filter((id) => !had.includes(id)), remove = had.filter((id) => !on.has(id));
  const filesIn = (id: string) => { const all = insideOf(folders, id); return files.filter((f) => f.folderId && all.includes(f.folderId)).map((f) => f.id); };
  const draw = (parentId: string | null, depth: number): React.ReactNode => (
    <>
      {folders.filter((f) => f.parentId === parentId).map((f) => {
        const inside = filesIn(f.id), n = inside.filter((id) => on.has(id)).length;
        return (
          <div key={f.id}>
            <label className="nb-pick tight" style={{ paddingLeft: depth * 24 }}>
              <input type="checkbox" disabled={!inside.length} checked={inside.length > 0 && n === inside.length} ref={(el) => { if (el) el.indeterminate = n > 0 && n < inside.length; }} onChange={(e) => flip(inside, e.target.checked)} />
              <FolderIcon size={18} /> <span className="grow"><b>{f.name}</b></span><small>{inside.length} file{inside.length === 1 ? "" : "s"}</small>
            </label>
            {draw(f.id, depth + 1)}
          </div>
        );
      })}
      {files.filter((f) => (f.folderId ?? null) === parentId).map((f) => (
        <label key={f.id} className="nb-pick tight" style={{ paddingLeft: depth * 24 }}>
          <input type="checkbox" checked={on.has(f.id)} onChange={(e) => flip([f.id], e.target.checked)} />
          <TypeIcon type={f.type} size={18} /> <span className="grow">{f.title}</span>
        </label>
      ))}
    </>
  );
  return (
    <Dialog title={`Choose What ${first} Can See`} size="m" onClose={onClose}
      foot={<Foot onClose={onClose} busy={busy} cancel="Not Now" disabled={!add.length && !remove.length} label={add.length && !remove.length ? `Share ${add.length} File${add.length === 1 ? "" : "s"}` : "Save"} onClick={() => run(async () => { if (add.length) await bulk({ action: "share", files: add, add: [mentor.id], remove: [] }); if (remove.length) await bulk({ action: "share", files: remove, add: [], remove: [mentor.id] }); onDone(on.size); })} />}>
      <p className="text-secondary">You can change this anytime. {first} can comment on the essays and documents you share, and edit sheets and your shared notes with you.</p>
      {files.length ? <div className="nb-choose">{draw(null, 0)}</div> : <p className="nb-empty"><DocIcon /> Your Notebook is empty. Make a file, then share it.</p>}
      <p className="small text-muted">Ticking a folder shares the files in it now. Anything you add later stays private until you share it.</p>
      {error && <Alert tone="danger">{error}</Alert>}
    </Dialog>
  );
}

export function AskDialog({ data, onClose, onDone }: { data: FilePayload; onClose: () => void; onDone: () => void }) {
  const options = data.doc.shares.filter((s) => data.shareable.some((m) => m.id === s.mentorId) && !data.requests.some((r) => r.mentorId === s.mentorId));
  const [mentorId, setMentorId] = useState(options[0]?.mentorId || "");
  const [est, setEst] = useState(60);
  const [note, setNote] = useState("");
  const { busy, error, run } = useRun();
  return (
    <Dialog title="Ask for a Review" onClose={onClose} foot={<Foot onClose={onClose} busy={busy} label="Send Request" disabled={!mentorId} onClick={() => run(async () => { await send(`/api/writing/${data.doc.id}/ask`, { mentorId, estMinutes: est, note }); onDone(); })} />}>
      <p className="text-secondary small">Your mentor gets an email and a message. The time they spend comes out of your hours with them.</p>
      <label className="field-label" htmlFor="ask-mentor">Mentor</label>
      <select id="ask-mentor" className="input" value={mentorId} onChange={(e) => setMentorId(e.target.value)}>
        {options.map((s) => <option key={s.mentorId} value={s.mentorId}>{s.name} ({minutesLabel(data.hoursLeft[s.mentorId] || 0)} left)</option>)}
      </select>
      <label className="field-label" htmlFor="ask-est">How Long Should It Take?</label>
      <select id="ask-est" className="input" value={est} onChange={(e) => setEst(Number(e.target.value))}>
        {ESTIMATE_OPTIONS.map((m) => <option key={m} value={m}>About {minutesLabel(m)}</option>)}
      </select>
      <label className="field-label" htmlFor="ask-note">Note (Optional)</label>
      <textarea id="ask-note" className="input" rows={3} maxLength={LIMITS.note} placeholder="What should they focus on?" value={note} onChange={(e) => setNote(e.target.value)} />
      {error && <Alert tone="danger">{error}</Alert>}
    </Dialog>
  );
}

export function LogDialog({ data, onClose, onDone }: { data: FilePayload; onClose: () => void; onDone: (minutes: number) => void }) {
  const left = Object.values(data.hoursLeft)[0] || 0;
  const asked = data.requests.length > 0;
  const [minutes, setMinutes] = useState<number>(left >= 30 ? 30 : 0);
  const [note, setNote] = useState("");
  const { busy, error, run } = useRun();
  const student = firstName(data.doc.student.name);
  return (
    <Dialog title={asked ? "Log Time and Finish the Review" : "Log Time"} onClose={onClose} foot={<Foot onClose={onClose} busy={busy} label={minutes ? "Log Time" : "Finish Review"} disabled={!minutes && !asked} onClick={() => run(async () => { await send(`/api/writing/${data.doc.id}/send-back`, { minutes, note }); onDone(minutes); })} />}>
      <p className="text-secondary small">For work outside of a call. It comes out of {student}&apos;s hours with you ({minutesLabel(left)} left) and they get an email.</p>
      <div className="nb-chips" role="radiogroup" aria-label="Time spent">
        {[...LOG_OPTIONS, ...(asked ? [0] : [])].map((m) => <button key={m} type="button" role="radio" aria-checked={minutes === m} disabled={m > left} className="nb-chip" onClick={() => setMinutes(m)}>{m ? minutesLabel(m) : "No Time"}</button>)}
      </div>
      {left < 30 && <Alert tone="warning">{student} doesn&apos;t have 30 minutes left. They can add hours on the package page.</Alert>}
      <label className="field-label" htmlFor="log-note">What Did You Do?</label>
      <textarea id="log-note" className="input" rows={3} maxLength={LIMITS.note} placeholder="Went through the opening and left comments" value={note} onChange={(e) => setNote(e.target.value)} />
      {error && <Alert tone="danger">{error}</Alert>}
    </Dialog>
  );
}
