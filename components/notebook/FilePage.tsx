"use client";

// One Notebook file (lib/writing.ts docPayload): the same page for the student (writes, shares, asks for reviews), a
// mentor (comments, edits sheets and shared notes, logs time) and an admin (reads everything). Parents read on their own
// server-drawn page (components/notebook/ParentPages.tsx).
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useConfirm } from "@/components/ConfirmDialog";
import { Alert, LoadingBlock } from "@/components/ui";
import { firstName, fmtDateTime } from "@/lib/format";
import { clearDraft, hasDraft, useFormDraft } from "@/lib/formDraft";
import { onLive } from "@/lib/realtimeClient";
import { EVENT_LABEL, LIMITS, countOf, htmlToText, minutesLabel, unitLabel } from "@/lib/writingRules";
import { countLine, fitsFor, wordDiff } from "@/lib/notebook/tools";
import { type SheetData, shownAll, toTsv } from "@/lib/notebook/sheet";
import { act, bulk, send } from "./api";
import { useCanPrint } from "./canPrint";
import Dialog from "./Dialog";
import { AskDialog, LogDialog, MoveDialog, ShareDialog, useRun } from "./dialogs";
import type { DraftEditorHandle, Picked } from "./editor/DraftEditor";
import { flush, newest } from "./editor/liveDoc";
import { printDoc } from "./editor/printDoc";
import { Chevron, CommentIcon, ExpandIcon, LockIcon } from "./icons";
import { ClashBar, SavedLine, useLiveDraft } from "./live";
import Menu from "./Menu";
import { PlainSheet, SheetChanges } from "./PlainSheet";
import { toast } from "./toast";
import type { Draft, FilePayload, Folder, Thread } from "./types";

const DraftEditor = dynamic(() => import("./editor/DraftEditor"), { ssr: false, loading: () => <div className="wr-page" aria-busy="true" /> }) as typeof import("./editor/DraftEditor").default;
const SheetEditor = dynamic(() => import("./SheetEditor"), { ssr: false, loading: () => <LoadingBlock lines={8} /> });
const HOME = "/dashboard/notebook";

export function FilePage({ docId, admin = false, meId = "" }: { docId: string; admin?: boolean; meId?: string }) {
  const api = admin ? `/api/admin/writing/${docId}` : `/api/writing/${docId}`;
  const router = useRouter();
  const canPrint = useCanPrint();
  const [data, setData] = useState<FilePayload | null>(null);
  const [err, setErr] = useState("");
  const [draftId, setDraftId] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [side, setSide] = useState(true);
  const [full, setFull] = useState(false);
  const [active, setActive] = useState<string | null>(null);
  const [composer, setComposer] = useState<Picked | null>(null);
  const [modal, setModal] = useState<null | "share" | "ask" | "log" | "move" | "versions" | "compare" | "limit" | "history">(null);
  const [folders, setFolders] = useState<Folder[]>([]);
  const editor = useRef<DraftEditorHandle>(null);
  const grid = useRef<SheetData | null>(null);
  const tab = useRef(0); // the tab that's open, for its CSV
  const loaded = useRef(false);
  const downloading = useRef(false);
  const { confirm, ask, dialog } = useConfirm();

  const load = useCallback(async () => {
    const r = await fetch(api, { cache: "no-store" }).catch(() => null);
    const d = r ? await r.json().catch(() => ({})) : {};
    if (!r?.ok) {
      const words = r ? d.error || "Couldn't load this file." : "Can't reach MentorsMD. Check your connection and reload.";
      // A failed refresh keeps the file open, unless it's gone or no longer shared with them.
      if (loaded.current && r?.status !== 403 && r?.status !== 404) toast(words, { error: true });
      else setErr(r?.status === 404 ? "This file isn't here any more. It may have been deleted, or it's no longer shared with you." : words);
      return;
    }
    loaded.current = true;
    setErr("");
    setData(d);
    setDraftId((cur) => (cur && d.drafts.some((x: Draft) => x.id === cur) ? cur : d.drafts.find((x: Draft) => x.isMain)?.id || d.drafts[0]?.id || null));
  }, [api]);
  useEffect(() => { void load(); }, [load]);
  // Someone else saved, commented or shared. What's being typed here stays (./editor/liveDoc).
  useEffect(() => onLive((event, payload: { docId?: string }) => { if (event === "writing" && (!payload?.docId || payload.docId === docId)) void load(); }), [docId, load]);
  // A comment or reply that isn't sent is kept (CommentBox) while they look around the site; closing the tab would lose it.
  useEffect(() => {
    const unload = (e: BeforeUnloadEvent) => { if (!downloading.current && hasDraft(`nb-${docId}-`)) e.preventDefault(); };
    window.addEventListener("beforeunload", unload);
    return () => window.removeEventListener("beforeunload", unload);
  }, [docId]);
  useEffect(() => {
    document.body.classList.toggle("nb-fullscreen", full);
    if (!full) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented && !document.querySelector(".modal-scrim, .rx-pop, .sh-pop")) setFull(false); };
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("keydown", esc); document.body.classList.remove("nb-fullscreen"); };
  }, [full]);

  const draft = data?.drafts.find((d) => d.id === draftId) ?? null;
  const main = !!draft?.isMain;
  const threads = useMemo(() => [...(data?.threads ?? [])].sort((a, b) => a.anchor - b.anchor), [data]);
  const highlights = useMemo(() => (main ? threads.filter((t) => !t.resolvedAt).map((t) => ({ id: t.id, quote: t.quote, anchor: t.anchor })) : []), [threads, main]);
  useEffect(() => { editor.current?.focusComment(active); }, [active]);

  if (err) return <div className="stack"><Alert tone="danger">{err}</Alert><div><Link className="btn btn-sm" href={admin ? "/admin/writing" : HOME}>Back to {admin ? "All Files" : "the Notebook"}</Link></div></div>;
  if (!data || !draft) return <LoadingBlock lines={8} />;
  const { doc, viewer } = data;
  const student = viewer === "student", mentor = viewer === "mentor", essay = doc.type === "ESSAY", sheet = doc.type === "SHEET";
  const final = doc.status === "FINAL";
  const editable = data.canEdit;
  const open = threads.filter((t) => !t.resolvedAt), resolved = threads.filter((t) => t.resolvedAt);
  const post = (path: string, body: unknown, method: "POST" | "PATCH" | "DELETE" = "POST") => send(`/api/writing/${docId}${path}`, body, method);
  const settle = async () => { if (await flush(draft.id)) return true; toast("Not saved yet, so we stayed here. Check your connection.", { error: true }); return false; };
  const words = () => (sheet ? toTsv(shownAll(grid.current ?? draft.sheet!)) : text);
  const back = admin ? { href: "/admin/writing", label: "All Files" } : mentor ? { href: `${HOME}?student=${doc.student.id}`, label: doc.student.name } : doc.folderId ? { href: `${HOME}?folder=${doc.folderId}`, label: doc.folderName! } : { href: HOME, label: "My Notebook" };
  const logged = data.hours.reduce((n, h) => n + h.minutes, 0);
  const download = async (format: string) => { if (editable && !(await settle())) return; downloading.current = true; window.setTimeout(() => { downloading.current = false; }, 3000); window.location.href = `/api/files/notebook/${docId}/${format}?${new URLSearchParams({ ...(main ? {} : { draft: draft.id }), ...(format === "csv" ? { tab: String(tab.current) } : {}) })}`; };
  const canAsk = student && !final && doc.shares.some((s) => data.shareable.some((m) => m.id === s.mentorId) && !data.requests.some((r) => r.mentorId === s.mentorId));
  const comment = () => {
    if (!main) return toast("Comments go on the main draft. Switch to it first.", { ms: 4200 });
    const p = editor.current?.pick();
    if (!p) return toast("Select some words first, then press Comment.", { ms: 4200 });
    if (p.quote.length > LIMITS.quote) return toast("That's a lot of words. Select a shorter part.", { error: true });
    setSide(true);
    setComposer(p);
  };
  const newDraft = (copy: boolean) => act(async () => { if (!(await settle())) return; const d = await post("/drafts", copy ? { fromDraftId: draft.id } : {}); await load(); setDraftId(d.id); toast(copy ? "Copied into a new draft" : "New draft made"); });

  return (
    <div className={`nb nb-file${full ? " nb-full" : ""}`}>
      {dialog}
      <header className="nb-top">
        <Link className="nb-back" href={back.href} onClick={(e) => { if (full) { e.preventDefault(); setFull(false); } }}><Chevron dir="left" size={16} /> {full ? "Exit Full Screen" : back.label}</Link>
        <div className="nb-head">
          <div className="nb-title">
            {student && <h1 className="sr-only">{doc.title}</h1>}
            {student ? <TitleBox key={doc.title} title={doc.title} onSave={(title) => act(async () => { await post("", { title }, "PATCH"); await load(); })} /> : <h1>{doc.title}</h1>}
            <p>
              {editable && !admin ? <SavedLine id={draft.id} /> : <span className="nb-saved">Updated {fmtDateTime(draft.updatedAt)}</span>}
              <span>{admin ? `${doc.student.name} · ${doc.shares.length ? `Shared With ${doc.shares.map((s) => s.name).join(", ")}` : "Not Shared"}` : mentor ? `${firstName(doc.student.name)}’s ${essay ? "essay" : sheet ? "sheet" : "document"}` : doc.shares.length ? `Shared With ${doc.shares.map((s) => firstName(s.name)).join(" and ")}` : "Only You"}</span>
              {student && logged > 0 && <span>{minutesLabel(logged)} logged</span>}
              {final && <span className="badge badge-success">Final</span>}
            </p>
          </div>
          <div className="nb-btns">
            <Menu label="File" right>
              {(close) => {
                const go = (fn: () => unknown) => () => { close(); void fn(); };
                return (
                  <>
                    {student && <button type="button" onClick={go(() => act(async () => { if (!(await settle())) return; const d = await post("/copy", {}); router.push(`${HOME}/${d.id}`); }))}>Make a Copy</button>}
                    {student && <button type="button" onClick={go(() => act(async () => { const r = await fetch("/api/writing", { cache: "no-store" }); setFolders((await r.json()).folders ?? []); setModal("move"); }))}>Move</button>}
                    <button type="button" onClick={go(() => navigator.clipboard.writeText(words()).then(() => toast("Text copied"), () => toast("Couldn't copy the text.", { error: true })))}>Copy All Text</button>
                    <hr />
                    {sheet ? <><button type="button" onClick={go(() => download("xlsx"))}>Download for Excel</button><button type="button" onClick={go(() => download("csv"))}>Download This Tab as CSV</button></>
                      : <><button type="button" onClick={go(() => download("docx"))}>Download for Word</button>{canPrint && <button type="button" onClick={go(() => printDoc(newest(draft.id, draft.version, { html: draft.html }).html))}>Print or Save as PDF</button>}</>}
                    {!admin && (student || editable) && <><hr /><button type="button" onClick={go(async () => { if (await settle()) setModal("versions"); })}>Earlier Versions</button></>}
                    {essay && data.drafts.length > 1 && <button type="button" onClick={go(async () => { if (!editable || (await settle())) { await load(); setModal("compare"); } })}>Compare Drafts</button>}
                    {student && essay && <button type="button" onClick={go(() => setModal("limit"))}>Set a Length Limit</button>}
                    {data.events.length > 0 && <button type="button" onClick={go(() => setModal("history"))}>History</button>}
                    {student && essay && <button type="button" onClick={go(() => act(async () => {
                      if (final) { await post("", { status: "DRAFTING" }, "PATCH"); await load(); return; }
                      if (!(await settle()) || !(await confirm({ title: "Mark This Final?", body: "Editing locks until you reopen it, and any open review requests are closed.", confirmLabel: "Mark Final" }))) return;
                      await post("", { status: "FINAL" }, "PATCH"); await load();
                    }))}>{final ? "Reopen for Editing" : "Mark Final"}</button>}
                    {student && <><hr /><button type="button" className="danger" onClick={go(() => act(async () => { if (!(await confirm({ title: `Delete “${doc.title}”?`, body: "Mentors it's shared with can't open it any more. You can put it back from Recently Deleted for 30 days.", confirmLabel: "Delete", danger: true }))) return; await flush(draft.id); await bulk({ action: "delete", files: [docId] }); router.push(back.href); }))}>Delete</button></>}
                  </>
                );
              }}
            </Menu>
            {canAsk && <button type="button" className="btn btn-sm" onClick={() => setModal("ask")}>Ask for a Review</button>}
            {student && <button type="button" className="btn btn-sm btn-primary" onClick={() => setModal("share")}>Share</button>}
            {mentor && <button type="button" className="btn btn-sm btn-primary" onClick={() => setModal("log")}>Log Time</button>}
          </div>
        </div>
      </header>

      {mentor && data.requests[0] && <div className="nb-note"><b>{firstName(doc.student.name)} asked you to review this</b> on {fmtDateTime(data.requests[0].createdAt)}, about {minutesLabel(data.requests[0].estMinutes)}.{data.requests[0].note && <> “{data.requests[0].note}”</>} Log your time when you&apos;re done.</div>}
      {student && data.requests.map((r) => <div key={r.id} className="nb-note">Waiting on {firstName(r.mentorName)} since {fmtDateTime(r.createdAt)}, about {minutesLabel(r.estMinutes)}. <button type="button" className="btn-link link" onClick={() => act(async () => { await post("/remind", { mentorId: r.mentorId }); toast(`Reminder sent to ${firstName(r.mentorName)}`); await load(); })}>Send a Reminder</button></div>)}
      {mentor && !editable && <div className="nb-note"><LockIcon size={16} /> You can comment on this {essay ? "essay" : "document"}. Only {firstName(doc.student.name)} can change the words.</div>}
      {admin && <div className="nb-note"><LockIcon size={16} /> Read only. The MentorsMD team can see every draft and comment, but can&apos;t change them.</div>}

      {essay && data.drafts.length + (student ? 1 : 0) > 1 && (
        <div className="nb-tabs">
          <div className="nb-chips" role="group" aria-label="Drafts">
            {data.drafts.map((d) => <button key={d.id} type="button" className="nb-chip" aria-pressed={d.id === draft.id} onClick={() => { setDraftId(d.id); setComposer(null); setActive(null); void load(); }}>{d.name}{d.isMain && data.drafts.length > 1 && <span className="nb-tag">Main</span>}</button>)}
          </div>
          {student && !final && (
            <Menu label="Add a Draft" className="btn btn-sm btn-ghost">
              {(close) => <><button type="button" onClick={() => { close(); void newDraft(true); }}>Copy of {draft.name}</button><button type="button" onClick={() => { close(); void newDraft(false); }}>Blank Draft</button></>}
            </Menu>
          )}
          {student && data.drafts.length > 1 && (
            <Menu label="This Draft" className="btn btn-sm btn-ghost">
              {(close) => (
                <>
                  <button type="button" onClick={() => { close(); void act(async () => { const r = await ask({ title: "Rename This Draft", confirmLabel: "Save", reason: { label: "Name", singleLine: true, initial: draft.name } }); const name = String(r || "").trim(); if (!name) return; await post(`/drafts/${draft.id}`, { name }, "PATCH"); await load(); }); }}>Rename</button>
                  {!main && !final && <button type="button" onClick={() => { close(); void act(async () => { if (!(await settle())) return; await post(`/drafts/${draft.id}`, { isMain: true }, "PATCH"); await load(); toast(`${draft.name} is now the main draft. Mentors see this one.`); }); }}>Make It the Main Draft</button>}
                  {!main && !final && <button type="button" className="danger" onClick={() => { close(); void act(async () => { if (!(await confirm({ title: `Delete ${draft.name}?`, body: "This draft is deleted for good. Your other drafts stay.", confirmLabel: "Delete Draft", danger: true }))) return; await flush(draft.id); await post(`/drafts/${draft.id}`, {}, "DELETE"); setDraftId(null); await load(); }); }}>Delete</button>}
                </>
              )}
            </Menu>
          )}
          {student && !main && <span className="small text-muted">Mentors only see the main draft.</span>}
        </div>
      )}

      {sheet ? (
        <SheetEditor key={draft.id} docId={docId} draftId={draft.id} name={doc.title} sheet={draft.sheet ?? { cols: [""], rows: [[""]] }} version={draft.version} editable={editable} onChange={(g) => { grid.current = g; }} onTab={(i) => { tab.current = i; }} />
      ) : (
        <div className={`nb-desk${side ? "" : " solo"}`}>
          <div className="nb-paper ph-no-capture">
            <WordsEditor key={draft.id} ref_={editor} docId={docId} draft={draft} editable={editable} label={doc.title} highlights={highlights} onText={setText}
              onClickComment={(id) => { setSide(true); setActive(id); window.setTimeout(() => document.getElementById(`nb-th-${id}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" }), 60); }}
              onComment={data.canComment ? comment : undefined}
              tools={<>
                <button type="button" className="rx-b wide" aria-label={open.length ? `Comments ${open.length}` : "Comments"} aria-pressed={side} onClick={() => setSide(!side)}><CommentIcon size={16} /> <span className="rx-lab">Comments</span>{open.length ? ` ${open.length}` : ""}</button>
                <button type="button" className="rx-b" title={full ? "Exit Full Screen" : "Full Screen"} aria-label={full ? "Exit Full Screen" : "Full Screen"} aria-pressed={full} onClick={() => setFull(!full)}><ExpandIcon size={16} /></button>
              </>} />
            <Counts text={text} limit={essay ? doc.limitCount : null} unit={doc.limitUnit} />
          </div>
          {side && (
            <aside className="nb-comments" aria-label="Comments">
              <h2>Comments</h2>
              {composer && <Composer draftKey={`nb-${docId}-new`} quote={composer.quote} mentors={student ? doc.shares.map((s) => ({ id: s.mentorId, name: s.name })) : []} student={student} onCancel={() => setComposer(null)} onSend={async (body, mentorId) => { await flush(draft.id); const d = await post("/threads", { quote: composer.quote, anchor: composer.anchor, body, mentorId }); setComposer(null); await load(); setActive(d.id); }} />}
              {!main ? <p className="small text-muted">Comments are on the main draft.</p> : open.length === 0 && !composer ? <p className="small text-muted">{data.canComment ? "Select words and press Comment in the toolbar." : "No open comments."}</p> : null}
              {main && open.map((t) => <ThreadCard key={t.id} docId={docId} t={t} meId={meId} viewer={viewer} several={doc.shares.length > 1} on={active === t.id} canAct={data.canReply} onClick={() => { const next = active === t.id ? null : t.id; setActive(next); if (next && !editor.current?.locate(next)) toast("Those words have changed since the comment.", { ms: 3200 }); }} onAct={async (b) => { await send(`/api/writing/threads/${t.id}`, b); await load(); }} />)}
              {main && resolved.length > 0 && (
                <details><summary>Resolved {resolved.length}</summary>
                  <div className="stack-sm">{resolved.map((t) => <ThreadCard key={t.id} docId={docId} t={t} meId={meId} viewer={viewer} several={doc.shares.length > 1} on={active === t.id} canAct={data.canReply} onClick={() => setActive(active === t.id ? null : t.id)} onAct={async (b) => { await send(`/api/writing/threads/${t.id}`, b); await load(); }} />)}</div>
                </details>
              )}
            </aside>
          )}
        </div>
      )}
      {data.hours.length > 0 && (
        <section className="nb-hours"><h2>Time Logged</h2><ul>{data.hours.map((h) => <li key={h.id}><b>{minutesLabel(h.minutes)}</b> by {h.mentorName}, {fmtDateTime(h.createdAt)}{h.note ? <span>{h.note.replace(/^(Notebook|Writing Room): /, "")}</span> : null}</li>)}</ul></section>
      )}

      {modal === "share" && <ShareDialog files={[doc]} mentors={data.shareable} onClose={() => setModal(null)} onDone={() => { setModal(null); toast("Sharing saved"); void load(); }} />}
      {modal === "ask" && <AskDialog data={data} onClose={() => setModal(null)} onDone={() => { setModal(null); toast("Review request sent"); void load(); }} />}
      {modal === "log" && <LogDialog data={data} onClose={() => setModal(null)} onDone={(m) => { setModal(null); toast(m ? `${minutesLabel(m)} logged` : "Review finished"); void load(); }} />}
      {modal === "move" && <MoveDialog count={`“${doc.title}”`} folders={folders} from={doc.folderId} onClose={() => setModal(null)} onMove={async (to) => { await bulk({ action: "move", files: [docId], to }); setModal(null); toast(`Moved to ${folders.find((f) => f.id === to)?.name || "My Notebook"}`); await load(); }} />}
      {modal === "versions" && <VersionsDialog docId={docId} draft={draft} editable={editable} onClose={() => setModal(null)} onBack={async () => { setModal(null); await load(); toast("Went back to that version"); }} />}
      {modal === "compare" && <CompareDialog drafts={data.drafts} start={draft.id} onClose={() => setModal(null)} />}
      {modal === "limit" && <LimitDialog count={doc.limitCount} unit={doc.limitUnit} onClose={() => setModal(null)} onSave={async (b) => { await post("", b, "PATCH"); setModal(null); await load(); }} />}
      {modal === "history" && (
        <Dialog title="History" onClose={() => setModal(null)}>
          <ul className="nb-history">{data.events.map((e) => <li key={e.id}><span><b>{e.actor ? (e.actor.role === "ADMIN" ? "MentorsMD" : e.actor.name) : "Someone"}</b> {EVENT_LABEL[e.action] || e.action.toLowerCase()}{e.detail ? ` ${["SHARED", "UNSHARED", "ASKED", "REMINDED", "MOVED", "COPIED"].includes(e.action) ? e.detail : `(${e.detail})`}` : ""}</span><small>{fmtDateTime(e.createdAt)}</small></li>)}</ul>
        </Dialog>
      )}
    </div>
  );
}

function TitleBox({ title, onSave }: { title: string; onSave: (t: string) => void }) {
  const [v, setV] = useState(title);
  return <input className="nb-name big" aria-label="Name" maxLength={LIMITS.title} value={v} onChange={(e) => setV(e.target.value)} onBlur={() => { const t = v.trim(); if (t && t !== title) onSave(t); else setV(title); }} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") setV(title); }} />;
}

// Opens the draft for saving before its editor draws.
function WordsEditor({ ref_, docId, draft, editable, ...rest }: { ref_: React.RefObject<DraftEditorHandle | null>; docId: string; draft: Draft; editable: boolean; label: string; highlights: { id: string; quote: string; anchor: number }[]; onText: (t: string) => void; onClickComment: (id: string) => void; onComment?: () => void; tools: React.ReactNode }) {
  useLiveDraft(docId, draft.id, draft.version);
  return (
    <>
      {editable && <ClashBar id={draft.id} />}
      <DraftEditor ref={ref_} draftId={draft.id} html={draft.html} version={draft.version} editable={editable} {...rest} />
    </>
  );
}

function Counts({ text, limit, unit }: { text: string; limit: number | null; unit: string | null }) {
  if (!limit) return <div className="nb-counts"><span>{countLine(text)}</span></div>;
  const n = countOf(text, unit), over = n > limit;
  const fits = fitsFor(unit === "WORDS" ? "words" : "chars", limit, text);
  return (
    <div className="nb-counts">
      <span><b className={over ? "over" : ""}>{n.toLocaleString()}</b> of {limit.toLocaleString()} {unitLabel(unit)}{over ? `, ${(n - limit).toLocaleString()} over` : ""}</span>
      {fits.map((f) => <span key={f.name} className={f.over ? "over" : "ok"}>{f.over ? `${f.over.toLocaleString()} over for ${f.name}` : `Fits ${f.name}`} {f.max.toLocaleString()}</span>)}
    </div>
  );
}

// What's typed is kept under draftKey, so opening another comment, hiding the comments or leaving the page doesn't lose it.
function CommentBox({ draftKey, onSend, onCancel, placeholder, button, autoFocus }: { draftKey: string; onSend: (body: string) => Promise<unknown>; onCancel?: () => void; placeholder: string; button: string; autoFocus?: boolean }) {
  const [v, setV] = useState("");
  useFormDraft<string>(draftKey, v, setV, (t) => !t.trim());
  const { busy, error, run } = useRun();
  return (
    <div className="stack-sm">
      <textarea className="input" rows={3} maxLength={LIMITS.comment} autoFocus={autoFocus} placeholder={placeholder} aria-label={placeholder} value={v} onChange={(e) => setV(e.target.value)} />
      {error && <span className="small nb-err">{error}</span>}
      <div className="nb-btns nb-foot">
        {onCancel && <button type="button" className="btn btn-sm" onClick={() => { clearDraft(draftKey); onCancel(); }}>Cancel</button>}
        <button type="button" className="btn btn-sm btn-primary" disabled={busy || !v.trim()} onClick={() => run(async () => { await onSend(v.trim()); clearDraft(draftKey); setV(""); })}>{button}</button>
      </div>
    </div>
  );
}

function Composer({ draftKey, quote, mentors, student, onCancel, onSend }: { draftKey: string; quote: string; mentors: { id: string; name: string }[]; student: boolean; onCancel: () => void; onSend: (body: string, mentorId: string | null) => Promise<unknown> }) {
  const [mentorId, setMentorId] = useState(mentors[0]?.id ?? "");
  return (
    <div className="nb-thread on">
      <blockquote>{quote}</blockquote>
      {student && mentors.length > 1 && <select className="input" aria-label="Who this is for" value={mentorId} onChange={(e) => setMentorId(e.target.value)}>{mentors.map((m) => <option key={m.id} value={m.id}>For {m.name}</option>)}</select>}
      <CommentBox draftKey={draftKey} autoFocus placeholder={student && !mentors.length ? "Write a note to yourself" : "Write a comment"} button="Comment" onCancel={onCancel} onSend={(b) => onSend(b, mentorId || null)} />
    </div>
  );
}

function ThreadCard({ docId, t, on, onClick, canAct, onAct, viewer, several, meId }: { docId: string; t: Thread; on: boolean; onClick: () => void; canAct: boolean; onAct: (b: { action: string; body?: string }) => Promise<unknown>; viewer: string; several: boolean; meId: string }) {
  return (
    <div id={`nb-th-${t.id}`} className={`nb-thread t${t.tone}${on ? " on" : ""}${t.resolvedAt ? " done" : ""}`}>
      <button type="button" className="nb-quote" aria-expanded={on} onClick={onClick}><blockquote>{t.quote}</blockquote></button>
      {viewer !== "mentor" && (several || viewer === "admin") && t.mentor && t.author.id !== t.mentor.id && <small>For {t.mentor.name}</small>}
      {t.replies.map((r) => <div key={r.id} className="nb-msg"><b>{r.author.id === meId ? "You" : r.author.name}</b> <small>{fmtDateTime(r.createdAt)}</small><p>{r.body}</p></div>)}
      {t.resolvedAt && <small>Resolved{t.resolvedBy ? ` by ${t.resolvedBy.id === meId ? "you" : firstName(t.resolvedBy.name)}` : ""}, {fmtDateTime(t.resolvedAt)}</small>}
      {canAct && (on ? (
        <div className="stack-sm">
          {!t.resolvedAt && <CommentBox draftKey={`nb-${docId}-${t.id}`} placeholder="Reply" button="Reply" onSend={(body) => onAct({ action: "reply", body })} />}
          <button type="button" className="btn btn-sm" onClick={() => act(() => onAct({ action: t.resolvedAt ? "reopen" : "resolve" }))}>{t.resolvedAt ? "Reopen" : "Mark Resolved"}</button>
        </div>
      ) : <button type="button" className="btn-link link small" onClick={onClick}>{t.resolvedAt ? "Reopen" : "Reply or Resolve"}</button>)}
    </div>
  );
}

type Save = { id: string; createdAt: string; html: string; sheet: SheetData | null; by: string | null };
function VersionsDialog({ docId, draft, editable, onClose, onBack }: { docId: string; draft: Draft; editable: boolean; onClose: () => void; onBack: () => Promise<unknown> }) {
  const [saves, setSaves] = useState<Save[] | null>(null);
  const [at, setAt] = useState<Save | null>(null);
  const [changes, setChanges] = useState(false);
  const { busy, error, run } = useRun();
  useEffect(() => {
    void run(async () => {
      const r = await fetch(`/api/writing/${docId}/saves?draft=${draft.id}`, { cache: "no-store" });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "Couldn't load the earlier versions.");
      setSaves(d.saves);
      setAt(d.saves[0] ?? null);
    });
  }, [docId, draft.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // The version before the one that's open (the list is newest first).
  const before = at && saves ? saves[saves.indexOf(at) + 1]?.sheet : null;
  return (
    <Dialog title="Earlier Versions" size="l" onClose={onClose} foot={<><button type="button" className="btn" onClick={onClose}>Close</button>{at && editable && <button type="button" className="btn btn-primary" disabled={busy} onClick={() => run(async () => { await send(`/api/writing/${docId}/saves`, { saveId: at.id, draftId: draft.id }); await onBack(); })}>Go Back to This Version</button>}</>}>
      {error && <Alert tone="danger">{error}</Alert>}
      {saves?.length === 0 && <p className="text-secondary">No earlier versions yet. We keep one every ten minutes while someone is working, and each time a different person starts.</p>}
      {saves && saves.length > 0 && (
        <div className="nb-versions">
          <div className="nb-vlist">{saves.map((s) => <button key={s.id} type="button" aria-pressed={at?.id === s.id} onClick={() => setAt(s)}>{fmtDateTime(s.createdAt)}<small>{s.by || ""}</small></button>)}</div>
          <div className="nb-vshow">{at?.sheet ? <>
            {before && <label className="nb-vcheck"><input type="checkbox" checked={changes} onChange={(e) => setChanges(e.target.checked)} /> Show what changed since the version before</label>}
            {before && changes ? <SheetChanges was={before} now={at.sheet} /> : <PlainSheet key={at.id} sheet={at.sheet} />}
          </> : at ? <div className="wr-view" dangerouslySetInnerHTML={{ __html: at.html }} /> : null}</div>
        </div>
      )}
    </Dialog>
  );
}
function CompareDialog({ drafts, start, onClose }: { drafts: Draft[]; start: string; onClose: () => void }) {
  const [b, setB] = useState(start);
  const [a, setA] = useState(drafts.find((d) => d.id !== start)!.id);
  const text = (id: string) => { const d = drafts.find((x) => x.id === id)!; return htmlToText(newest(d.id, d.version, { html: d.html }).html); };
  const pick = (v: string, set: (s: string) => void, label: string) => <label className="grow stack-sm"><span className="field-label">{label}</span><select className="input" value={v} onChange={(e) => set(e.target.value)}>{drafts.map((d) => <option key={d.id} value={d.id}>{d.name}{d.isMain ? " (main)" : ""}</option>)}</select></label>;
  return (
    <Dialog title="Compare Drafts" size="l" onClose={onClose}>
      <div className="row" style={{ gap: 12 }}>{pick(a, setA, "From")}{pick(b, setB, "To")}</div>
      <p className="small text-muted"><del className="nb-del">Taken out</del> <ins className="nb-ins">Added</ins></p>
      <div className="nb-diff">{wordDiff(text(a), text(b)).map((p, i) => (p.t === "same" ? <span key={i}>{p.s}</span> : p.t === "add" ? <ins key={i} className="nb-ins">{p.s}</ins> : <del key={i} className="nb-del">{p.s}</del>))}</div>
    </Dialog>
  );
}

function LimitDialog({ count, unit, onClose, onSave }: { count: number | null; unit: string | null; onClose: () => void; onSave: (b: { limitCount: number | null; limitUnit: string }) => Promise<unknown> }) {
  const [n, setN] = useState(count ? String(count) : "");
  const [u, setU] = useState(unit || "CHARS");
  const { busy, error, run } = useRun();
  return (
    <Dialog title="Set a Length Limit" onClose={onClose} foot={<><button type="button" className="btn" onClick={onClose}>Cancel</button><button type="button" className="btn btn-primary" disabled={busy} onClick={() => run(() => onSave({ limitCount: n ? Number(n) : null, limitUnit: u }))}>Save</button></>}>
      <div className="row" style={{ gap: 8 }}>
        <input className="input" inputMode="numeric" aria-label="Limit" placeholder="No limit" value={n} onChange={(e) => setN(e.target.value.replace(/\D/g, "").slice(0, 6))} />
        <select className="input" aria-label="Counted in" value={u} onChange={(e) => setU(e.target.value)}><option value="CHARS">Characters</option><option value="WORDS">Words</option></select>
      </div>
      <p className="small text-muted">Leave it empty for no limit.</p>
      {error && <Alert tone="danger">{error}</Alert>}
    </Dialog>
  );
}
