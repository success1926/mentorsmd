"use client";

// The Notebook's lists (/dashboard/notebook): a student's folders and files, or the files a mentor's students shared with
// them. Data from GET /api/writing. Where you are is in the address (?folder=, ?shared=<mentor>, ?view=private|deleted),
// so Back works; ?with=<mentor> opens "Choose What Jordan Can See" (after booking).
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, EmptyState, LoadingBlock, PageHeader, PersonAvatar } from "@/components/ui";
import { useConfirm } from "@/components/ConfirmDialog";
import { firstName, fmtDateTime } from "@/lib/format";
import { onLive } from "@/lib/realtimeClient";
import { LIMITS, minutesLabel, typeLabel } from "@/lib/writingRules";
import { act, bulk, goTo, send } from "./api";
import { ChooseDialog, MoveDialog, NewDialog, ShareDialog } from "./dialogs";
import { Chevron, DocIcon, FolderIcon, PlusIcon, SearchIcon, TypeIcon } from "./icons";
import Menu from "./Menu";
import { toast } from "./toast";
import type { FileRow, MentorData, StudentData } from "./types";

const HOME = "/dashboard/notebook";
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function NotebookHome({ meId }: { meId: string }) {
  const [data, setData] = useState<StudentData | MentorData | null>(null);
  const [err, setErr] = useState("");
  const load = useCallback(async () => {
    const r = await fetch("/api/writing", { cache: "no-store" }).catch(() => null);
    if (!r) return setErr("Can't reach MentorsMD. Check your connection and reload.");
    const d = await r.json().catch(() => ({}));
    if (!r.ok) setErr(d.error || "Couldn't load the Notebook.");
    else { setData(d); setErr(""); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => onLive((event) => { if (event === "writing") void load(); }), [load]);
  if (err && !data) return <Alert tone="danger">{err}</Alert>;
  if (!data) return <LoadingBlock cards={3} />;
  return data.role === "student" ? <StudentHome data={data} reload={load} meId={meId} /> : <MentorHome data={data} meId={meId} />;
}

function SideRow({ on, onClick, icon, children, n }: { on: boolean; onClick: () => void; icon: React.ReactNode; children: React.ReactNode; n?: number }) {
  return <button type="button" className="nb-siderow" aria-current={on || undefined} onClick={onClick}>{icon}<span className="grow">{children}</span>{n !== undefined && <span className="n">{n}</span>}</button>;
}

function FileLine({ d, meta, right, picked, onPick }: { d: FileRow; meta: string; right: React.ReactNode; picked?: boolean; onPick?: (on: boolean) => void }) {
  return (
    <li className={`nb-row${picked ? " on" : ""}`}>
      {onPick && <label className="nb-tick"><input type="checkbox" aria-label={`Select ${d.title}`} checked={!!picked} onChange={(e) => onPick(e.target.checked)} /></label>}
      <span className="nb-ico"><TypeIcon type={d.type} size={20} /></span>
      <Link href={`${HOME}/${d.id}`} className="nb-main ph-no-capture"><b>{d.title}</b><small>{meta}</small></Link>
      <span className="nb-right">{right}</span>
    </li>
  );
}

function StudentHome({ data, reload, meId }: { data: StudentData; reload: () => Promise<void>; meId: string }) {
  const router = useRouter();
  const at = useSearchParams();
  const { docs, folders, mentors } = data;
  const folder = folders.find((f) => f.id === at.get("folder")) ?? null;
  const shared = at.get("shared"), view = at.get("view"), withId = at.get("with");
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [modal, setModal] = useState<{ kind: "new"; type: string } | { kind: "share"; files: FileRow[] } | { kind: "move"; files: FileRow[]; folders: string[]; what: string; from: string | null } | null>(null);
  const { confirm, dialog } = useConfirm();
  const place = `${folder?.id}|${shared}|${view}`;
  useEffect(() => { setPicked(new Set()); setQ(""); }, [place]);

  // Mentors files are still shared with, though the package ended.
  const everyone = useMemo(() => {
    const m = new Map(mentors.map((x) => [x.id, { id: x.id, name: x.name, photoUrl: x.photoUrl, active: true }]));
    docs.forEach((d) => d.shares.forEach((s) => { if (!m.has(s.mentorId)) m.set(s.mentorId, { id: s.mentorId, name: s.name, photoUrl: s.photoUrl, active: false }); }));
    return [...m.values()];
  }, [docs, mentors]);
  const inFolder = (id: string): number => docs.filter((d) => d.folderId === id).length + folders.filter((f) => f.parentId === id).reduce((n, f) => n + inFolder(f.id), 0);
  const term = q.trim().toLowerCase();
  const path: typeof folders = [];
  for (let f = folder; f && path.length < 10; f = folders.find((x) => x.id === f!.parentId) ?? null) path.unshift(f);
  const folderName = (id: string | null) => folders.find((f) => f.id === id)?.name;
  const person = everyone.find((m) => m.id === shared);
  const flat = !!term || !!person || view === "private";
  const files = docs.filter((d) => (term ? d.title.toLowerCase().includes(term) : person ? d.shares.some((s) => s.mentorId === person.id) : view === "private" ? !d.shares.length : (folderName(d.folderId) ? d.folderId : null) === (folder?.id ?? null)));
  const tiles = term ? folders.filter((f) => f.name.toLowerCase().includes(term)) : flat || view === "deleted" ? [] : folders.filter((f) => f.parentId === (folder?.id ?? null));
  const chosen = docs.filter((d) => picked.has(d.id));
  const done = async (text?: string) => { setModal(null); setPicked(new Set()); await reload(); if (text) toast(text); };
  const by = (d: FileRow) => (d.editedById === meId || !d.editedById ? "You" : firstName(d.shares.find((s) => s.mentorId === d.editedById)?.name || "Mentor"));

  const remove = (fileIds: string[], folderIds: string[], what: string) => act(async () => {
    const r = await bulk({ action: "delete", files: fileIds, folders: folderIds });
    await done();
    toast(`${what} deleted`, { action: { label: "Undo", onClick: () => act(async () => { await bulk({ action: "restore", files: r.files, folders: r.folders }); await reload(); }) } });
  });
  const deleteFolder = async () => {
    if (!folder) return;
    const n = inFolder(folder.id);
    if (n && !(await confirm({ title: `Delete “${folder.name}”?`, body: `The ${plural(n, "file")} inside ${n === 1 ? "goes" : "go"} with it. You can put them back from Recently Deleted for 30 days.`, confirmLabel: "Delete Folder", danger: true }))) return;
    goTo(folder.parentId ? `${HOME}?folder=${folder.parentId}` : HOME);
    await remove([], [folder.id], "Folder");
  };
  const withMentor = mentors.find((m) => m.id === withId);

  return (
    <div className="nb">
      {dialog}
      <PageHeader title="Notebook" lede="Your folders, documents and sheets. Everything is private until you share it with a mentor." />
      <div className="nb-home">
        <aside className="nb-side">
          <Menu className="btn btn-primary nb-new" label={<><PlusIcon /> New</>}>
            {(close) => (
              <>
                {[["DOC", "Document"], ["SHEET", "Sheet"], ["ESSAY", "Essay"]].map(([k, l]) => <button key={k} type="button" onClick={() => { close(); setModal({ kind: "new", type: k }); }}><TypeIcon type={k} /> {l}</button>)}
                <button type="button" onClick={() => { close(); setModal({ kind: "new", type: "FOLDER" }); }}><FolderIcon /> Folder</button>
                <hr />
                <button type="button" onClick={() => { close(); setModal({ kind: "new", type: "UPLOAD" }); }}><DocIcon /> Upload a Word File</button>
              </>
            )}
          </Menu>
          <nav aria-label="Notebook">
            <SideRow on={!person && !view} onClick={() => goTo(HOME)} icon={<FolderIcon />} n={docs.length}>My Notebook</SideRow>
            <h2>Shared With</h2>
            {everyone.map((m) => <SideRow key={m.id} on={person?.id === m.id} onClick={() => goTo(`${HOME}?shared=${m.id}`)} icon={<PersonAvatar person={m} size={22} fontSize={9} />} n={docs.filter((d) => d.shares.some((s) => s.mentorId === m.id)).length}>{m.name}{!m.active && <small>Package ended</small>}</SideRow>)}
            <SideRow on={view === "private"} onClick={() => goTo(`${HOME}?view=private`)} icon={<span className="nb-dot" />} n={docs.filter((d) => !d.shares.length).length}>Only Me</SideRow>
            {data.deleted.length > 0 && <SideRow on={view === "deleted"} onClick={() => goTo(`${HOME}?view=deleted`)} icon={<span className="nb-dot" />} n={data.deleted.length}>Recently Deleted</SideRow>}
          </nav>
          {data.parent.eligible && <ParentSwitch parent={data.parent} reload={reload} />}
        </aside>

        <section className="nb-list" aria-label="Files">
          <div className="nb-search"><SearchIcon /><input type="search" aria-label="Search your Notebook" placeholder="Search your Notebook" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <div className="nb-where">
            {term ? <h2>Results for “{q.trim()}”</h2> : person ? (
              <>
                <h2>Shared With {firstName(person.name)}</h2>
                {person.active ? <button type="button" className="btn btn-sm" onClick={() => goTo(`${HOME}?shared=${person.id}&with=${person.id}`)}>Choose What {firstName(person.name)} Can See</button> : null}
              </>
            ) : view === "private" ? <h2>Only Me</h2> : view === "deleted" ? <h2>Recently Deleted</h2> : folder ? (
              <>
                <div className="nb-crumbs">
                  <button type="button" onClick={() => goTo(HOME)}>My Notebook</button>
                  {path.slice(0, -1).map((f) => <span key={f.id}><Chevron size={14} /><button type="button" onClick={() => goTo(`${HOME}?folder=${f.id}`)}>{f.name}</button></span>)}
                  <Chevron size={14} />
                  <FolderName key={folder.id} name={folder.name} onSave={(name) => act(async () => { await send(`/api/writing/folders/${folder.id}`, { name }, "PATCH"); await reload(); })} />
                </div>
                <div className="nb-btns">
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => setModal({ kind: "move", files: [], folders: [folder.id], what: `“${folder.name}”`, from: folder.parentId })}>Move Folder</button>
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => void deleteFolder()}>Delete Folder</button>
                </div>
              </>
            ) : <h2>My Notebook</h2>}
          </div>

          {picked.size > 0 && (
            <div className="nb-bar" role="region" aria-label="Selected files">
              <b>{plural(chosen.length, "file")} selected</b>
              <span className="nb-btns">
                <button type="button" className="btn btn-sm btn-primary" onClick={() => setModal({ kind: "share", files: chosen })}>Share</button>
                <button type="button" className="btn btn-sm" onClick={() => setModal({ kind: "move", files: chosen, folders: [], what: plural(chosen.length, "File"), from: chosen.every((d) => d.folderId === chosen[0]?.folderId) ? chosen[0]?.folderId ?? null : "-" })}>Move</button>
                <button type="button" className="btn btn-sm" onClick={() => void remove(chosen.map((d) => d.id), [], plural(chosen.length, "file"))}>Delete</button>
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => setPicked(new Set())}>Clear</button>
              </span>
            </div>
          )}

          {tiles.length > 0 && (
            <div className="nb-tiles">
              {tiles.map((f) => <button key={f.id} type="button" className="nb-tile" onClick={() => goTo(`${HOME}?folder=${f.id}`)}><FolderIcon size={22} /><span><b>{f.name}</b><small>{plural(inFolder(f.id), "file")}</small></span></button>)}
            </div>
          )}

          {view === "deleted" && !term ? (
            <ul className="nb-rows">
              {data.deleted.map((d) => (
                <li key={d.id} className="nb-row">
                  <span className="nb-ico"><TypeIcon type={d.type} size={20} /></span>
                  <span className="nb-main"><b>{d.title}</b><small>Deleted {fmtDateTime(d.deletedAt)}</small></span>
                  <span className="nb-right"><button type="button" className="btn btn-sm" onClick={() => act(async () => { await bulk({ action: "restore", files: [d.id] }); await reload(); toast("Put back"); })}>Put Back</button></span>
                </li>
              ))}
            </ul>
          ) : files.length > 0 ? (
            <ul className="nb-rows">
              {files.map((d) => (
                <FileLine key={d.id} d={d} picked={picked.has(d.id)} onPick={(on) => { const n = new Set(picked); if (on) n.add(d.id); else n.delete(d.id); setPicked(n); }}
                  meta={[`${typeLabel(d.type)}${flat && folderName(d.folderId) ? ` in ${folderName(d.folderId)}` : ""}`, `${by(d)}, ${fmtDateTime(d.updatedAt)}`, d.openComments ? plural(d.openComments, "open comment") : ""].filter(Boolean).join(" · ")}
                  right={<>
                    {d.request && <span className="badge badge-warning">Waiting on {firstName(d.shares.find((s) => s.mentorId === d.request!.mentorId)?.name || "Mentor")}</span>}
                    {d.minutesLogged > 0 && <span className="nb-time">{minutesLabel(d.minutesLogged)} logged</span>}
                    <button type="button" className="nb-who" aria-label={`Share ${d.title}. ${d.shares.length ? `Shared with ${d.shares.map((s) => s.name).join(", ")}` : "Only you can see it"}`} onClick={() => setModal({ kind: "share", files: [d] })}>
                      {d.shares.length ? d.shares.map((s) => <span key={s.mentorId} title={s.name} className={mentors.some((m) => m.id === s.mentorId) ? "" : "ended"}><PersonAvatar person={{ id: s.mentorId, name: s.name, photoUrl: s.photoUrl }} size={26} fontSize={10} /></span>) : <span className="nb-only">Only Me</span>}
                    </button>
                  </>} />
              ))}
            </ul>
          ) : docs.length === 0 && !folder && !term ? (
            <EmptyState title="Start Your Notebook" action={<button type="button" className="btn btn-primary" onClick={() => setModal({ kind: "new", type: "DOC" })}>Make a File</button>}>
              Write notes and essays, keep a school list, and sort them into folders. Share a file with a mentor when you&apos;re ready.
            </EmptyState>
          ) : tiles.length === 0 ? <p className="nb-none">{term ? "Nothing in your Notebook has that name." : person ? `Nothing is shared with ${firstName(person.name)} yet.` : folder ? "This folder is empty." : "Nothing here."}</p> : null}
        </section>
      </div>

      {modal?.kind === "new" && <NewDialog start={modal.type} folder={folder} onClose={() => setModal(null)} onMade={(id, type) => { if (type === "FOLDER") { void done("Folder made"); } else router.push(`${HOME}/${id}`); }} />}
      {modal?.kind === "share" && <ShareDialog files={modal.files} mentors={mentors} onClose={() => setModal(null)} onDone={() => void done("Sharing saved")} />}
      {modal?.kind === "move" && <MoveDialog count={modal.what} folders={folders} moving={modal.folders} from={modal.from} onClose={() => setModal(null)} onMove={async (to) => { await bulk({ action: "move", files: modal.files.map((d) => d.id), folders: modal.folders, to }); await done(`Moved to ${folderName(to) || "My Notebook"}`); }} />}
      {withMentor && <ChooseDialog mentor={withMentor} files={docs} folders={folders} onClose={() => goTo(shared ? `${HOME}?shared=${shared}` : HOME)} onDone={(n) => { goTo(`${HOME}?shared=${withMentor.id}`); void done(`${firstName(withMentor.name)} can see ${plural(n, "file")}`); }} />}
    </div>
  );
}

function FolderName({ name, onSave }: { name: string; onSave: (name: string) => void }) {
  const [v, setV] = useState(name);
  const save = () => { const t = v.trim(); if (t && t !== name) onSave(t); else setV(name); };
  return <input className="nb-name" aria-label="Folder name" maxLength={LIMITS.folderName} size={Math.max(6, v.length + 1)} value={v} onChange={(e) => setV(e.target.value)} onBlur={save} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") setV(name); }} />;
}

function ParentSwitch({ parent, reload }: { parent: StudentData["parent"]; reload: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const flip = async (on: boolean) => { setBusy(true); await act(async () => { await send("/api/me/writing-parent", { on }, "PATCH"); await reload(); }); setBusy(false); };
  return (
    <div className="nb-parent">
      <label className="nb-switch">
        <span><b>Let My Parent Read Along</b><small>Read only. Files marked Only Me stay private.</small></span>
        <input type="checkbox" role="switch" checked={parent.on} disabled={busy} onChange={(e) => void flip(e.target.checked)} />
      </label>
      {parent.on && parent.link && (
        <>
          <button type="button" className="btn btn-sm" onClick={() => navigator.clipboard.writeText(parent.link!).then(() => toast("Link copied"), () => toast("Couldn't copy the link.", { error: true }))}>Copy the Link for Your Parent</button>
          <small>Anyone with this link can read your shared files. Turn this off to stop it working.</small>
        </>
      )}
      {parent.on && parent.minor && <small>They&apos;ll see it on the parent page they already have.</small>}
    </div>
  );
}

function MentorHome({ data, meId }: { data: MentorData; meId: string }) {
  const at = useSearchParams();
  const [q, setQ] = useState("");
  const people = useMemo(() => {
    const m = new Map(data.students.map((s) => [s.id, s]));
    data.docs.forEach((d) => { if (d.student) m.set(d.student.id, d.student); });
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [data]);
  const who = people.find((p) => p.id === at.get("student")) ?? null;
  const asked = data.docs.filter((d) => d.request);
  const onlyAsked = at.get("view") === "asked";
  const term = q.trim().toLowerCase();
  const files = (onlyAsked ? asked : data.docs).filter((d) => (!who || d.student?.id === who.id) && (!term || d.title.toLowerCase().includes(term) || !!d.student?.name.toLowerCase().includes(term)));
  return (
    <div className="nb">
      <PageHeader title="Student Notebooks" lede="Files your students share with you. Comment on their essays and documents, fill in sheets and your shared notes together, and log your time from any file." />
      <div className="nb-home">
        <aside className="nb-side">
          <nav aria-label="Students">
            <SideRow on={!who && !onlyAsked} onClick={() => goTo(HOME)} icon={<FolderIcon />} n={data.docs.length}>Shared Files</SideRow>
            {asked.length > 0 && <SideRow on={onlyAsked} onClick={() => goTo(`${HOME}?view=asked`)} icon={<span className="nb-dot hot" />} n={asked.length}>Asked for a Review</SideRow>}
            {people.length > 0 && <h2>Students</h2>}
            {people.map((p) => <SideRow key={p.id} on={who?.id === p.id} onClick={() => goTo(`${HOME}?student=${p.id}`)} icon={<PersonAvatar person={p} size={22} fontSize={9} />} n={data.docs.filter((d) => d.student?.id === p.id).length}>{p.name}</SideRow>)}
          </nav>
        </aside>
        <section className="nb-list" aria-label="Files">
          <div className="nb-search"><SearchIcon /><input type="search" aria-label="Search shared files" placeholder="Search files or students" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <div className="nb-where">
            <h2>{who ? who.name : onlyAsked ? "Asked for a Review" : "Shared Files"}</h2>
            {who && <span className="small text-muted">{minutesLabel(data.hoursLeft[who.id] || 0)} left with you</span>}
          </div>
          {files.length > 0 ? (
            <ul className="nb-rows">
              {files.map((d) => (
                <FileLine key={d.id} d={d}
                  meta={[typeLabel(d.type), who ? "" : d.student?.name, `${d.editedById === meId ? "You" : d.editedById && d.editedById !== d.student?.id ? "Another mentor" : firstName(d.student?.name || "Student")}, ${fmtDateTime(d.updatedAt)}`, d.openComments ? plural(d.openComments, "open comment") : ""].filter(Boolean).join(" · ")}
                  right={<>
                    {d.request && <span className="badge badge-warning">Asked You to Review</span>}
                    {d.minutesLogged > 0 && <span className="nb-time">{minutesLabel(d.minutesLogged)} logged</span>}
                  </>} />
              ))}
            </ul>
          ) : data.docs.length === 0 && !people.length ? (
            <EmptyState title="Nothing Shared Yet">When a student books hours with you, a folder for the two of you shows up here with what they want to work on.</EmptyState>
          ) : <p className="nb-none">{term ? "Nothing matches that." : who ? `${firstName(who.name)} hasn't shared any files with you yet.` : "Nothing here."}</p>}
        </section>
      </div>
    </div>
  );
}
