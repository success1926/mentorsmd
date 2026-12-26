"use client";

// Writing Room: one document (lib/writing.ts docPayload). The same page for
// the student (edits drafts, shares, asks for reviews, replies), a mentor
// (highlights words to comment, logs time and sends it back) and an admin
// (reads every draft, comment and the History). Parents read on the
// server-drawn parent page instead.
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Modal } from "@/components/Modal";
import { useConfirm } from "@/components/ConfirmDialog";
import { Alert, LoadingBlock, PersonAvatar } from "@/components/ui";
import { fmtDateTime } from "@/lib/format";
import { postJson } from "@/lib/postJson";
import { onLive } from "@/lib/realtimeClient";
import {
  ESTIMATE_OPTIONS, EVENT_LABEL, LOG_OPTIONS, WRITING_FOLDERS, cleanHtml, countOf, folderLabel, htmlToText, kindLabel, minutesLabel, statusLabel, unitLabel,
} from "@/lib/writingRules";

type Person = { id: string; name: string };
type Thread = {
  id: string; quote: string; anchor: number; createdAt: string; resolvedAt: string | null; resolvedBy: Person | null; author: Person; tone: number;
  replies: { id: string; body: string; createdAt: string; author: Person & { isStudent: boolean } }[];
};
type Draft = { id: string; name: string; isMain: boolean; html: string; updatedAt: string };
type Payload = {
  doc: {
    id: string; title: string; kind: string; folder: string; school: string | null; limitCount: number | null; limitUnit: string | null; status: string; updatedAt: string;
    student: Person; shares: { mentorId: string; name: string; photoUrl: string | null; tone: number }[];
  };
  viewer: "student" | "mentor" | "admin";
  canEdit: boolean; canComment: boolean; canReply: boolean; mentorAccess: "comment" | "read" | null;
  drafts: Draft[]; threads: Thread[];
  requests: { id: string; mentorId: string; mentorName: string; estMinutes: number; note: string | null; createdAt: string; remindedAt: string | null }[];
  hours: { id: string; minutes: number; createdAt: string; note: string | null; mentorName: string }[];
  events: { id: string; createdAt: string; action: string; detail: string | null; actor: { name: string; role: string } | null }[];
  hoursLeft: Record<string, number>;
  shareable: { id: string; name: string; access: string; minutesLeft: number }[];
};

const first = (name: string) => name.split(" ")[0] || name;
const when = (d: string) => fmtDateTime(d);
const norm = (s: string) => s.replace(/\s+/g, " ");

// Wrap each comment's words in a <mark> (inside one container's text).
function paintHighlights(root: HTMLElement, threads: Thread[], active: string | null) {
  root.querySelectorAll("mark[data-t]").forEach((m) => {
    const p = m.parentNode!;
    while (m.firstChild) p.insertBefore(m.firstChild, m);
    p.removeChild(m);
    p.normalize();
  });
  const sorted = [...threads].filter((t) => !t.resolvedAt).sort((a, b) => b.anchor - a.anchor);
  for (const t of sorted) {
    const rawNodes: { node: Text; start: number }[] = [];
    let raw = "";
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      rawNodes.push({ node: n as Text, start: raw.length });
      raw += (n as Text).data;
    }
    const q = t.quote;
    // Match ignoring runs of whitespace.
    const re = new RegExp(q.split(" ").map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+"));
    const m = re.exec(raw);
    if (!m) continue;
    const s = m.index, e = m.index + m[0].length;
    for (const { node, start } of rawNodes) {
      const end = start + node.data.length;
      if (end <= s || start >= e) continue;
      const a = Math.max(s, start) - start, b = Math.min(e, end) - start;
      const range = document.createRange();
      range.setStart(node, a);
      range.setEnd(node, b);
      const mark = document.createElement("mark");
      mark.dataset.t = t.id;
      mark.className = `t${t.tone}${active === t.id ? " on" : ""}`;
      range.surroundContents(mark);
    }
  }
}

export function WritingDoc({ docId, admin = false }: { docId: string; admin?: boolean }) {
  const api = admin ? `/api/admin/writing/${docId}` : `/api/writing/${docId}`;
  const [data, setData] = useState<Payload | null>(null);
  const [err, setErr] = useState("");
  const [draftId, setDraftId] = useState<string | null>(null);
  const [active, setActive] = useState<string | null>(null);
  const [composer, setComposer] = useState<{ quote: string; anchor: number } | null>(null);
  const [floatAt, setFloatAt] = useState<{ x: number; y: number; quote: string; anchor: number } | null>(null);
  const [save, setSave] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [count, setCount] = useState(0);
  const [modal, setModal] = useState<null | "share" | "ask" | "back" | "details">(null);
  const [toast, setToast] = useState("");
  const paper = useRef<HTMLDivElement>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const unsaved = useRef<{ draftId: string; html: string } | null>(null);
  const bases = useRef<Record<string, string>>({});
  const saving = useRef<Promise<boolean>>(Promise.resolve(true));
  const flushRef = useRef<() => Promise<boolean>>(undefined);
  const conflictRef = useRef(false);
  const shown = useRef<string | null>(null);
  const loaded = useRef(false);
  const missedUpdate = useRef(false); // something changed while they were typing
  const [conflict, setConflict] = useState(false);
  const [saveError, setSaveError] = useState("");
  const { confirm, dialog } = useConfirm();

  const load = useCallback(async () => {
    const r = await fetch(api, { cache: "no-store" }).catch(() => null);
    const d = r ? await r.json().catch(() => ({})) : {};
    if (!r?.ok) {
      const text = r ? d.error || "Couldn't load this document." : "Can't reach MentorsMD. Check your connection and reload.";
      // A failed refresh keeps the document open, unless it's gone or no longer shared with them.
      if (loaded.current && r?.status !== 403 && r?.status !== 404) setToast(text);
      else setErr(text);
      return;
    }
    loaded.current = true;
    setErr("");
    setData(d);
    setDraftId((cur) => (cur && d.drafts.some((x: Draft) => x.id === cur) ? cur : d.drafts.find((x: Draft) => x.isMain)?.id || d.drafts[0]?.id || null));
  }, [api]);
  useEffect(() => { load(); }, [load]);
  // Not while they're typing: that waits until they click out of the text (onLeave).
  useEffect(() => onLive((event, payload: any) => {
    if (event !== "writing" || payload?.docId !== docId) return;
    if (document.activeElement === paper.current) missedUpdate.current = true;
    else load();
  }), [docId, load]);
  useEffect(() => { if (toast) { const t = setTimeout(() => setToast(""), 2800); return () => clearTimeout(t); } }, [toast]);

  const draft = data?.drafts.find((d) => d.id === draftId) || null;
  const isMain = !!draft?.isMain;
  const editable = !!data && data.viewer === "student" && data.canEdit;
  const threads = useMemo(() => [...(data?.threads || [])].sort((a, b) => a.anchor - b.anchor), [data]);

  // Put the draft into the page (only when the draft or comments change,
  // never while typing, so the cursor doesn't jump).
  useEffect(() => {
    const el = paper.current;
    if (!el || !draft) return;
    if (document.activeElement === el && shown.current === draft.id) return;
    if (unsaved.current?.draftId === draft.id) return;
    shown.current = draft.id;
    bases.current[draft.id] = String(draft.updatedAt);
    el.innerHTML = draft.html;
    if (isMain) paintHighlights(el, threads, active);
    setCount(countOf(htmlToText(draft.html), data?.doc.limitUnit));
  }, [draft?.id, draft?.html, threads, active, isMain, data?.doc.limitUnit]); // eslint-disable-line react-hooks/exhaustive-deps

  async function post(url: string, body: unknown, method: "POST" | "PATCH" | "DELETE" = "POST") {
    const { ok, data: d } = await postJson(url, body, method);
    if (!ok) throw new Error(d.error || "Something went wrong. Try again.");
    return d;
  }
  // For buttons with nowhere of their own to show a problem.
  async function act(fn: () => Promise<void>) {
    try { await fn(); } catch (e: any) { setToast(e.message); }
  }

  // ---- Student: saving as they type ----
  // Words that aren't saved yet stay in `unsaved` until the website confirms
  // them, so a lost connection, a refresh or another tab can't lose them.
  function onInput() {
    const el = paper.current;
    if (!el || !draft) return;
    unsaved.current = { draftId: draft.id, html: el.innerHTML };
    setCount(countOf(htmlToText(el.innerHTML), data?.doc.limitUnit));
    if (conflict) return;
    setSave("saving");
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(flush, 1200);
  }
  // Saves what's unsaved. One save at a time. False: not saved.
  function flush(): Promise<boolean> {
    clearTimeout(saveTimer.current);
    const run = async (): Promise<boolean> => {
      const mine = unsaved.current;
      if (!mine) return true;
      if (conflictRef.current) return false;
      const html = cleanHtml(mine.html);
      const r = await fetch(`/api/writing/${docId}/drafts/${mine.draftId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ html, base: bases.current[mine.draftId] }) }).catch(() => null);
      const d = r ? await r.json().catch(() => ({})) : {};
      if (r?.ok) {
        bases.current[mine.draftId] = d.updatedAt;
        if (unsaved.current === mine) { unsaved.current = null; setSave("saved"); }
        setData((x) => (x ? { ...x, drafts: x.drafts.map((y) => (y.id === mine.draftId ? { ...y, html, updatedAt: d.updatedAt } : y)) } : x));
        return true;
      }
      if (r?.status === 409 && d.code === "NEWER") { conflictRef.current = true; setConflict(true); }
      setSaveError(d.error || "");
      setSave("error");
      return false;
    };
    const next = saving.current.then(run, run);
    saving.current = next;
    return next;
  }
  flushRef.current = flush;
  useEffect(() => {
    if (save !== "error" || conflict) return;
    const t = setInterval(() => flushRef.current?.(), 10_000);
    return () => clearInterval(t);
  }, [save, conflict]);
  useEffect(() => {
    const back = () => { flushRef.current?.(); };
    // Last chance while leaving: sent even as the page closes.
    const parting = () => {
      const mine = unsaved.current;
      if (!mine || conflictRef.current) return;
      const body = JSON.stringify({ html: cleanHtml(mine.html), base: bases.current[mine.draftId] });
      if (body.length < 60_000) fetch(`/api/writing/${docId}/drafts/${mine.draftId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body, keepalive: true }).catch(() => {});
    };
    const hide = () => { if (document.visibilityState === "hidden") back(); };
    const leaving = (e: BeforeUnloadEvent) => { if (unsaved.current) { parting(); e.preventDefault(); e.returnValue = ""; } };
    window.addEventListener("online", back);
    window.addEventListener("pagehide", parting);
    window.addEventListener("beforeunload", leaving);
    document.addEventListener("visibilitychange", hide);
    return () => {
      window.removeEventListener("online", back);
      window.removeEventListener("pagehide", parting);
      window.removeEventListener("beforeunload", leaving);
      document.removeEventListener("visibilitychange", hide);
      parting();
    };
  }, [docId]);
  // Clicked out of the text: save, then show what changed while they typed.
  async function onLeave() {
    if (unsaved.current) await flush();
    if (!missedUpdate.current) return;
    missedUpdate.current = false;
    load();
  }
  // Before anything that moves away from this draft. False: stay here.
  async function settle() {
    if (await flush()) return true;
    setToast(conflictRef.current ? "Choose what to do with your unsaved words first." : "Not saved yet, so we stayed here. Check your connection.");
    return false;
  }
  async function keepMine() {
    const mine = unsaved.current;
    if (!mine) return;
    try {
      const d = await post(`/api/writing/${docId}/drafts`, { fromDraftId: mine.draftId });
      await post(`/api/writing/${docId}/drafts/${d.id}`, { html: cleanHtml(mine.html) }, "PATCH");
      dropMine();
      setDraftId(d.id);
      await load();
      setToast("Your words are in a new draft");
    } catch (e: any) { setToast(e.message); }
  }
  function dropMine() {
    unsaved.current = null;
    conflictRef.current = false;
    setConflict(false);
    setSave("saved");
    paper.current?.blur();
  }
  function onPaste(e: React.ClipboardEvent) {
    e.preventDefault();
    const html = e.clipboardData.getData("text/html");
    const text = e.clipboardData.getData("text/plain");
    const clean = html ? cleanHtml(html) : text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\n/g, "<br>");
    document.execCommand("insertHTML", false, clean);
  }
  function fmt(cmd: string) {
    try { document.execCommand(cmd); } catch { /* old browsers */ }
    onInput();
  }

  // ---- Mentor: highlight words to comment ----
  function onSelect() {
    if (!data?.canComment || !isMain) return;
    const sel = window.getSelection();
    const el = paper.current;
    if (!sel || sel.isCollapsed || !el || !sel.rangeCount || !el.contains(sel.anchorNode)) return setFloatAt(null);
    const quote = norm(sel.toString()).trim();
    if (quote.length < 2) return setFloatAt(null);
    // Which copy of these words (if they appear more than once).
    const pre = document.createRange();
    pre.setStart(el, 0);
    pre.setEnd(sel.getRangeAt(0).startContainer, sel.getRangeAt(0).startOffset);
    const before = norm(pre.toString());
    const full = norm(htmlToText(draft!.html));
    let k = 0, i = -1;
    for (let at = before.indexOf(quote); at >= 0 && at < before.length; at = before.indexOf(quote, at + 1)) k++;
    for (let n = 0, from = 0; n <= k; n++) { i = full.indexOf(quote, from); if (i < 0) break; from = i + 1; }
    const rect = sel.getRangeAt(0).getBoundingClientRect();
    setFloatAt({ x: rect.left + window.scrollX + rect.width / 2 - 50, y: rect.top + window.scrollY - 42, quote, anchor: Math.max(0, i) });
  }

  if (err) return <Alert tone="danger">{err}</Alert>;
  if (!data || !draft) return <LoadingBlock lines={8} />;
  const { doc, viewer } = data;
  const over = doc.limitCount ? count > doc.limitCount : false;
  const open = threads.filter((t) => !t.resolvedAt);
  const done = threads.filter((t) => t.resolvedAt);
  const backHref = admin ? "/admin/writing" : "/dashboard/writing";
  const myRequest = viewer === "mentor" ? data.requests[0] : null;
  const st = statusLabel(doc.status, { shared: doc.shares.length > 0, audience: viewer === "mentor" ? "mentor" : "student" });

  return (
    <div className="stack-lg" style={{ gap: 16 }}>
      {dialog}
      <div className="small text-muted">
        <Link className="link" href={backHref}>← {viewer === "student" ? "Writing Room" : "Student Writing"}</Link>
        {viewer === "student" ? ` · ${folderLabel(doc.folder)}${doc.school ? ` › ${doc.school}` : ""}` : ` · ${doc.student.name}`}
      </div>
      <div className="wr-head">
        <div className="stack-sm" style={{ gap: 4, minWidth: 0 }}>
          <h1 className="page-title" style={{ fontSize: 32 }}>{doc.title}</h1>
          <span className="wr-limit">{kindLabel(doc.kind)}{doc.limitCount ? ` · limit ${doc.limitCount.toLocaleString()} ${unitLabel(doc.limitUnit)}` : ""}</span>
        </div>
        {viewer === "student" && (
          <div className="row-wrap" style={{ gap: 8 }}>
            {editable && <button className="btn btn-sm" onClick={() => act(async () => { if (!(await settle())) return; const d = await post(`/api/writing/${docId}/drafts`, { fromDraftId: draft.id }); setDraftId(d.id); await load(); setToast("Copied into a new draft"); })}>+ New Draft</button>}
            {!isMain && <button className="btn btn-sm" onClick={() => act(async () => { if (!(await settle())) return; await post(`/api/writing/${docId}/drafts/${draft.id}`, { isMain: true }, "PATCH"); await load(); setToast(`${draft.name} is now the main draft`); })}>★ Make Main Draft</button>}
            {!isMain && <button className="btn btn-sm btn-ghost" onClick={() => act(async () => { if (await confirm({ title: `Delete ${draft.name}?`, body: "This draft is deleted for good. Your other drafts stay.", confirmLabel: "Delete Draft", danger: true })) { await post(`/api/writing/${docId}/drafts/${draft.id}`, {}, "DELETE"); if (unsaved.current?.draftId === draft.id) dropMine(); setDraftId(null); await load(); } })}>Delete Draft</button>}
            <button className="btn btn-sm btn-ghost" onClick={() => setModal("details")}>Details</button>
          </div>
        )}
      </div>

      {(viewer === "student" || viewer === "admin") && data.drafts.length > 1 && (
        <div className="wr-tabs" role="group" aria-label="Drafts">
          {data.drafts.map((d) => (
            <button key={d.id} className="wr-tab" aria-pressed={d.id === draft.id} onClick={async () => { if (editable && !(await settle())) return; setDraftId(d.id); setComposer(null); }}>
              {d.isMain ? "★ " : ""}{d.name}
            </button>
          ))}
        </div>
      )}

      <div className="wr-desk">
        <div className="wr-paperwrap">
          {editable ? (
            <div className="wr-tool" role="toolbar" aria-label="Formatting">
              {[["bold", "B"], ["italic", "I"], ["underline", "U"], ["strikeThrough", "S"]].map(([c, l]) => (
                <button key={c} type="button" tabIndex={-1} onMouseDown={(e) => { e.preventDefault(); fmt(c); }} aria-label={c} style={{ fontWeight: c === "bold" ? 700 : 400, fontStyle: c === "italic" ? "italic" : "normal", textDecoration: c === "underline" ? "underline" : c === "strikeThrough" ? "line-through" : "none" }}>{l}</button>
              ))}
              <span className="sep" />
              <button type="button" tabIndex={-1} onMouseDown={(e) => { e.preventDefault(); fmt("insertUnorderedList"); }}>• List</button>
              <button type="button" tabIndex={-1} onMouseDown={(e) => { e.preventDefault(); fmt("insertOrderedList"); }}>1. List</button>
              <span className="sep" />
              <button type="button" tabIndex={-1} onMouseDown={(e) => { e.preventDefault(); fmt("undo"); }} aria-label="Undo"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3" /></svg></button>
              <button type="button" tabIndex={-1} onMouseDown={(e) => { e.preventDefault(); fmt("redo"); }} aria-label="Redo"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 14l5-5-5-5M20 9H10a6 6 0 0 0 0 12h3" /></svg></button>
              <button type="button" tabIndex={-1} onMouseDown={(e) => { e.preventDefault(); fmt("removeFormat"); }}>Clear</button>
            </div>
          ) : (
            <div className="wr-note">
              {viewer === "mentor"
                ? data.canComment ? `You can't type in ${first(doc.student.name)}'s writing. Highlight any words to leave a comment.` : `${first(doc.student.name)}'s package with you has ended. You can read this for a little while longer, but not comment.`
                : viewer === "admin" ? "Read-only. Admins see every draft and every mentor's comments, but can't edit or comment."
                : "This document is marked final. Reopen it to keep editing."}
            </div>
          )}
          {conflict && (
            <Alert tone="warning">
              <div className="stack-sm">
                <span><b>This draft was changed in another tab or on another device.</b> The words you just typed here aren&apos;t saved, and nothing was overwritten.</span>
                <div className="row-wrap">
                  <button className="btn btn-sm btn-primary" onClick={keepMine}>Save Mine as a New Draft</button>
                  <button className="btn btn-sm" onClick={async () => { if (await confirm({ title: "Discard what you typed here?", body: "The other version stays.", confirmLabel: "Discard Mine", danger: true })) { dropMine(); await load(); } }}>Discard Mine</button>
                </div>
              </div>
            </Alert>
          )}
          {!isMain && <div className="wr-note">Comments are on the ★ main draft. Mentors only see the main draft.</div>}
          <div
            ref={paper}
            className="wr-paper ph-no-capture"
            contentEditable={editable}
            suppressContentEditableWarning
            spellCheck={editable}
            data-placeholder={editable ? "Start writing here, or paste from Word or Google Docs." : ""}
            aria-label={`${doc.title} text`}
            role={editable ? "textbox" : undefined}
            aria-multiline={editable || undefined}
            onInput={editable ? onInput : undefined}
            onFocus={editable ? () => { try { document.execCommand("defaultParagraphSeparator", false, "p"); } catch { /* old browsers */ } } : undefined}
            onBlur={editable ? onLeave : undefined}
            onPaste={editable ? onPaste : undefined}
            onMouseUp={() => setTimeout(onSelect, 0)}
            onKeyUp={(e) => { if (e.shiftKey) onSelect(); }}
            onClick={(e) => { const m = (e.target as HTMLElement).closest("mark[data-t]") as HTMLElement | null; if (m) setActive(m.dataset.t || null); }}
          />
          <div className="wr-count">
            <span>
              {doc.limitCount ? (
                <><b className={over ? "over" : "ok"}>{count.toLocaleString()}</b> / {doc.limitCount.toLocaleString()} {unitLabel(doc.limitUnit)}{over ? " · over the limit" : ""}</>
              ) : `${count.toLocaleString()} ${unitLabel(doc.limitUnit, count)}`}
            </span>
            <span>{editable ? (save === "saving" ? "Saving…" : conflict ? "Not saved" : save === "error" ? saveError || "Not saved yet. We keep trying; stay on this page." : "Saved") : `Updated ${when(draft.updatedAt)}`}</span>
          </div>
        </div>

        <aside className="wr-rail" aria-label="Comments">
          {viewer === "student" && (
            <div className="card stack-sm" style={{ padding: 14 }}>
              <div className="row" style={{ justifyContent: "space-between" }}>
                <span className="small text-muted">Shared with</span>
                <span className="wr-stack">{doc.shares.length ? doc.shares.map((s) => <PersonAvatar key={s.mentorId} person={{ id: s.mentorId, name: s.name, photoUrl: s.photoUrl }} size={26} fontSize={10} />) : <span className="small text-muted">Only you</span>}</span>
              </div>
              <div className="row" style={{ justifyContent: "space-between" }}>
                <span className="small text-muted">Status</span>
                <span className={`badge ${st.tone ? `badge-${st.tone}` : ""}`}>{st.text}</span>
              </div>
              {data.requests.map((r) => (
                <div key={r.id} className="small text-muted">
                  Asked {first(r.mentorName)} {when(r.createdAt)} · about {minutesLabel(r.estMinutes)}
                  {" · "}
                  <button className="btn-link link small" onClick={async () => { try { await post(`/api/writing/${docId}/remind`, { mentorId: r.mentorId }); setToast(`Reminder emailed to ${r.mentorName}`); load(); } catch (e: any) { setToast(e.message); } }}>Send Reminder</button>
                </div>
              ))}
              <div className="row-wrap" style={{ gap: 6, marginTop: 4 }}>
                {doc.status !== "FINAL" && <button className="btn btn-sm" onClick={() => setModal("share")}>Share…</button>}
                {doc.status !== "FINAL" && doc.shares.some((s) => !data.requests.some((r) => r.mentorId === s.mentorId)) && (
                  <button className="btn btn-sm btn-primary" onClick={() => setModal("ask")}>Ask for a Review</button>
                )}
                {doc.status !== "FINAL" ? (
                  <button className="btn btn-sm btn-ghost" onClick={() => act(async () => { if (await confirm({ title: "Mark This Final?", body: "Editing locks until you reopen it, and any open review requests are closed.", confirmLabel: "Mark Final" })) { if (!(await settle())) return; await post(api, { status: "FINAL" }, "PATCH"); load(); } })}>Mark Final</button>
                ) : (
                  <button className="btn btn-sm btn-ghost" onClick={() => act(async () => { await post(api, { status: "DRAFTING" }, "PATCH"); load(); })}>Reopen</button>
                )}
              </div>
            </div>
          )}

          {viewer === "mentor" && (
            <div className="card stack-sm" style={{ padding: 14 }}>
              <div className="row" style={{ justifyContent: "space-between" }}>
                <span className="small text-muted">{first(doc.student.name)}&apos;s hours with you</span>
                <b className="small">{minutesLabel(Object.values(data.hoursLeft)[0] || 0)} left</b>
              </div>
              {myRequest ? (
                <div className="small text-muted">
                  Asked {when(myRequest.createdAt)} · about {minutesLabel(myRequest.estMinutes)}
                  {myRequest.note && <div style={{ fontStyle: "italic", marginTop: 4 }}>&ldquo;{myRequest.note}&rdquo;</div>}
                </div>
              ) : (
                <div className="small text-muted">No open review request. You can still comment and log time.</div>
              )}
              {data.canComment && (
                <div className="row-wrap" style={{ gap: 6, marginTop: 4 }}>
                  <button className="btn btn-sm btn-primary" onClick={() => setModal("back")}>Log Time and Send Back</button>
                </div>
              )}
            </div>
          )}

          {viewer === "admin" && (
            <div className="card stack-sm" style={{ padding: 14 }}>
              <div className="row" style={{ justifyContent: "space-between" }}><span className="small text-muted">Student</span><b className="small">{doc.student.name}</b></div>
              <div className="row" style={{ justifyContent: "space-between" }}><span className="small text-muted">Shared with</span><span className="small">{doc.shares.map((s) => s.name).join(", ") || "Only the student"}</span></div>
              <div className="row" style={{ justifyContent: "space-between" }}><span className="small text-muted">Status</span><span className={`badge ${st.tone ? `badge-${st.tone}` : ""}`}>{st.text}</span></div>
            </div>
          )}

          {composer && (
            <div className="wr-composer stack-sm">
              <span className="wr-quote">{composer.quote}</span>
              <CommentBox autoFocus placeholder="Write a comment" button="Comment" onCancel={() => setComposer(null)} onSend={async (body) => {
                const d = await post(`/api/writing/${docId}/threads`, { quote: composer.quote, anchor: composer.anchor, body });
                setComposer(null);
                setActive(d.id);
                await load();
              }} />
            </div>
          )}

          <h4>Open Comments ({isMain ? open.length : 0})</h4>
          {!isMain ? (
            <p className="small text-muted">Switch to the ★ main draft to see comments.</p>
          ) : open.length === 0 ? (
            <p className="small text-muted">{viewer === "mentor" && data.canComment ? "Highlight words in the text to comment." : "No open comments."}</p>
          ) : (
            open.map((t) => <ThreadCard key={t.id} t={t} onError={setToast} on={active === t.id} onClick={() => setActive(active === t.id ? null : t.id)} canAct={data.canReply} onAct={async (body) => { await post(`/api/writing/threads/${t.id}`, body); await load(); }} />)
          )}
          {isMain && done.length > 0 && (
            <>
              <h4>Resolved ({done.length})</h4>
              {done.map((t) => <ThreadCard key={t.id} t={t} onError={setToast} on={active === t.id} onClick={() => setActive(active === t.id ? null : t.id)} canAct={data.canReply} onAct={async (body) => { await post(`/api/writing/threads/${t.id}`, body); await load(); }} />)}
            </>
          )}

          {data.hours.length > 0 && (
            <>
              <h4>Time Logged</h4>
              {data.hours.map((h) => <div key={h.id} className="wr-hist"><b>{minutesLabel(h.minutes)}</b> by {h.mentorName} <span>· {when(h.createdAt)}</span></div>)}
            </>
          )}

          {data.events.length > 0 && (
            <>
              <h4>{viewer === "admin" ? "History" : "Recent"}</h4>
              {data.events.map((e) => (
                <div key={e.id} className="wr-hist">
                  <b>{e.actor ? first(e.actor.name) : "Someone"}</b> {EVENT_LABEL[e.action] || e.action.toLowerCase()}
                  {e.detail ? ` ${["SHARED", "UNSHARED", "ASKED", "REMINDED"].includes(e.action) ? e.detail : `(${e.detail})`}` : ""} <span>· {when(e.createdAt)}</span>
                </div>
              ))}
            </>
          )}
        </aside>
      </div>

      {floatAt && (
        <button className="wr-float" style={{ left: Math.max(8, floatAt.x), top: floatAt.y }} onMouseDown={(e) => { e.preventDefault(); setComposer({ quote: floatAt.quote, anchor: floatAt.anchor }); setFloatAt(null); window.getSelection()?.removeAllRanges(); }}>
          Comment
        </button>
      )}

      {modal === "share" && <ShareModal data={data} onClose={() => setModal(null)} onSave={async (ids) => { await post(api, { shares: ids }, "PATCH"); setModal(null); setToast("Sharing saved"); load(); }} />}
      {modal === "ask" && <AskModal data={data} onClose={() => setModal(null)} onSend={async (b) => { await post(`/api/writing/${docId}/ask`, b); setModal(null); setToast("Review request sent"); load(); }} />}
      {modal === "back" && <BackModal data={data} openCount={open.length} onClose={() => setModal(null)} onSend={async (b) => { await post(`/api/writing/${docId}/send-back`, b); setModal(null); setToast(`Sent back to ${first(doc.student.name)}`); load(); }} />}
      {modal === "details" && (
        <DetailsModal data={data} onClose={() => setModal(null)} onSave={async (b) => { await post(api, b, "PATCH"); setModal(null); load(); }}
          onDelete={() => act(async () => { if (await confirm({ title: `Delete "${doc.title}"?`, body: "It disappears from your Writing Room and from every mentor it's shared with.", confirmLabel: "Delete", danger: true })) { await post(api, {}, "DELETE"); unsaved.current = null; window.location.href = "/dashboard/writing"; } })} />
      )}
      {toast && <div role="status" className="badge badge-lg" style={{ position: "fixed", left: "50%", transform: "translateX(-50%)", bottom: 24, background: "var(--ink)", color: "var(--ground)", zIndex: 60, padding: "10px 16px" }}>{toast}</div>}
    </div>
  );
}

function CommentBox({ onSend, onCancel, placeholder, button, autoFocus }: { onSend: (body: string) => Promise<void>; onCancel?: () => void; placeholder: string; button: string; autoFocus?: boolean }) {
  const [v, setV] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <div className="stack-sm" onClick={(e) => e.stopPropagation()}>
      <textarea className="input" rows={3} autoFocus={autoFocus} placeholder={placeholder} aria-label={placeholder} value={v} onChange={(e) => setV(e.target.value)} />
      {error && <span className="small" style={{ color: "var(--danger)" }}>{error}</span>}
      <div className="row" style={{ justifyContent: "flex-end", gap: 6 }}>
        {onCancel && <button className="btn btn-sm" onClick={onCancel}>Cancel</button>}
        <button className="btn btn-sm btn-primary" disabled={busy || !v.trim()} onClick={async () => { setBusy(true); setError(""); try { await onSend(v.trim()); setV(""); } catch (e: any) { setError(e.message); } setBusy(false); }}>{button}</button>
      </div>
    </div>
  );
}

function ThreadCard({ t, on, onClick, canAct, onAct, onError }: { t: Thread; on: boolean; onClick: () => void; canAct: boolean; onAct: (b: { action: string; body?: string }) => Promise<void>; onError: (text: string) => void }) {
  return (
    <div className={`wr-th t${t.tone}${on ? " on" : ""}${t.resolvedAt ? " res" : ""}`} onClick={onClick} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter" && e.target === e.currentTarget) onClick(); }}>
      <span className="wr-quote">{t.quote}</span>
      {t.replies.map((r) => (
        <div key={r.id} className="wr-msg">
          <div className="who">{r.author.name}<span className="when">{fmtDateTime(r.createdAt)}</span></div>
          <div className="tx">{r.body}</div>
        </div>
      ))}
      {t.resolvedAt && <div className="wr-res">✓ Resolved{t.resolvedBy ? ` by ${first(t.resolvedBy.name)}` : ""} · {fmtDateTime(t.resolvedAt)}</div>}
      {on && canAct && (
        <div style={{ marginTop: 10 }}>
          {t.resolvedAt ? (
            <button className="btn btn-sm" onClick={(e) => { e.stopPropagation(); onAct({ action: "reopen" }).catch((err) => onError(err.message)); }}>Reopen</button>
          ) : (
            <>
              <CommentBox placeholder="Reply" button="Reply" onSend={(body) => onAct({ action: "reply", body })} />
              <button className="btn btn-sm" style={{ marginTop: 6 }} onClick={(e) => { e.stopPropagation(); onAct({ action: "resolve" }).catch((err) => onError(err.message)); }}>✓ Resolve</button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function ModalButtons({ onClose, busy, label, onClick, disabled }: { onClose: () => void; busy: boolean; label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <div className="row" style={{ justifyContent: "flex-end", gap: 8, marginTop: 16 }}>
      <button className="btn" onClick={onClose}>Cancel</button>
      <button className="btn btn-primary" disabled={busy || disabled} onClick={onClick}>{busy ? "Saving…" : label}</button>
    </div>
  );
}

function useRun() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async (fn: () => Promise<void>) => { setBusy(true); setError(""); try { await fn(); } catch (e: any) { setError(e.message); } setBusy(false); };
  return { busy, error, run };
}

function ShareModal({ data, onClose, onSave }: { data: Payload; onClose: () => void; onSave: (ids: string[]) => Promise<void> }) {
  const [ids, setIds] = useState<string[]>(data.doc.shares.map((s) => s.mentorId));
  const { busy, error, run } = useRun();
  const list = data.shareable;
  return (
    <Modal open onClose={onClose} label="Share">
      <div className="stack-sm">
        <h2 className="modal-title">Share &ldquo;{data.doc.title}&rdquo;</h2>
        <p className="text-secondary small">Only mentors you have an active package with are listed. They can read the ★ main draft and comment. They can&apos;t edit, and they can&apos;t see other mentors&apos; comments.</p>
        {list.length === 0 && <Alert tone="info">Book hours with a mentor first, then you can share your writing with them.</Alert>}
        {list.map((m) => (
          <label key={m.id} className="row card" style={{ gap: 10, padding: 10, cursor: m.access === "comment" ? "pointer" : "default" }}>
            <input type="checkbox" aria-label={`Share with ${m.name}`} checked={ids.includes(m.id)} disabled={m.access !== "comment" && !ids.includes(m.id)} onChange={(e) => setIds(e.target.checked ? [...ids, m.id] : ids.filter((x) => x !== m.id))} />
            <span className="grow"><b>{m.name}</b><br /><span className="small text-muted">{m.access === "comment" ? `${minutesLabel(m.minutesLeft)} left` : "Package ended (read-only for a few more days)"}</span></span>
          </label>
        ))}
        <p className="small text-muted">Turning someone off removes their access right away.</p>
        {error && <Alert tone="danger">{error}</Alert>}
        <ModalButtons onClose={onClose} busy={busy} label="Save" onClick={() => run(() => onSave(ids))} />
      </div>
    </Modal>
  );
}

function AskModal({ data, onClose, onSend }: { data: Payload; onClose: () => void; onSend: (b: { mentorId: string; estMinutes: number; note: string }) => Promise<void> }) {
  const options = data.doc.shares.filter((s) => !data.requests.some((r) => r.mentorId === s.mentorId));
  const [mentorId, setMentorId] = useState(options[0]?.mentorId || "");
  const [est, setEst] = useState(60);
  const [note, setNote] = useState("");
  const { busy, error, run } = useRun();
  return (
    <Modal open onClose={onClose} label="Ask for a review">
      <div className="stack-sm">
        <h2 className="modal-title">Ask for a Review</h2>
        <p className="text-secondary small">Your mentor gets an email and a note in your messages. The time they spend comes out of your hours with them.</p>
        <label className="small" htmlFor="ask-mentor"><b>Mentor</b></label>
        <select id="ask-mentor" className="input" value={mentorId} onChange={(e) => setMentorId(e.target.value)}>
          {options.map((s) => <option key={s.mentorId} value={s.mentorId}>{s.name} · {minutesLabel(data.hoursLeft[s.mentorId] || 0)} Left</option>)}
        </select>
        <label className="small" htmlFor="ask-est"><b>How Long Should It Take?</b></label>
        <select id="ask-est" className="input" value={est} onChange={(e) => setEst(Number(e.target.value))}>
          {ESTIMATE_OPTIONS.map((m) => <option key={m} value={m}>About {minutesLabel(m)}</option>)}
        </select>
        <label className="small" htmlFor="ask-note"><b>Note</b> <span className="text-muted">(optional)</span></label>
        <textarea id="ask-note" className="input" rows={3} maxLength={1000} placeholder="What should they focus on?" value={note} onChange={(e) => setNote(e.target.value)} />
        <p className="small text-muted">Written work is logged in 30- or 60-minute blocks. If it needs more than your estimate, your mentor will ask in messages.</p>
        {error && <Alert tone="danger">{error}</Alert>}
        <ModalButtons onClose={onClose} busy={busy} label="Send Request" disabled={!mentorId} onClick={() => run(() => onSend({ mentorId, estMinutes: est, note }))} />
      </div>
    </Modal>
  );
}

function BackModal({ data, openCount, onClose, onSend }: { data: Payload; openCount: number; onClose: () => void; onSend: (b: { minutes: number; note: string }) => Promise<void> }) {
  const [minutes, setMinutes] = useState<number>(60);
  const [note, setNote] = useState("");
  const { busy, error, run } = useRun();
  const left = Object.values(data.hoursLeft)[0] || 0;
  return (
    <Modal open onClose={onClose} label="Log time and send back">
      <div className="stack-sm">
        <h2 className="modal-title">Log Time and Send Back</h2>
        <p className="text-secondary small">The time comes out of {first(data.doc.student.name)}&apos;s hours with you ({minutesLabel(left)} left) and shows in the package&apos;s hours log with this document&apos;s name. They get an email that you&apos;re done ({openCount} open comment{openCount === 1 ? "" : "s"}).</p>
        <label className="small" htmlFor="back-min"><b>Time Spent</b></label>
        <select id="back-min" className="input" value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
          {LOG_OPTIONS.map((m) => <option key={m} value={m} disabled={m > left}>{minutesLabel(m)}</option>)}
          <option value={0}>Don&apos;t Log Time</option>
        </select>
        <label className="small" htmlFor="back-note"><b>Note to {first(data.doc.student.name)}</b> <span className="text-muted">(optional)</span></label>
        <textarea id="back-note" className="input" rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
        <p className="small text-muted">Like any written work, the student can raise a problem with logged time from the package page.</p>
        {error && <Alert tone="danger">{error}</Alert>}
        <ModalButtons onClose={onClose} busy={busy} label="Send Back" onClick={() => run(() => onSend({ minutes, note }))} />
      </div>
    </Modal>
  );
}

function DetailsModal({ data, onClose, onSave, onDelete }: { data: Payload; onClose: () => void; onSave: (b: Record<string, unknown>) => Promise<void>; onDelete: () => void }) {
  const d = data.doc;
  const [title, setTitle] = useState(d.title);
  const [folder, setFolder] = useState(d.folder);
  const [school, setSchool] = useState(d.school || "");
  const [limit, setLimit] = useState(d.limitCount ? String(d.limitCount) : "");
  const [unit, setUnit] = useState(d.limitUnit || "CHARS");
  const { busy, error, run } = useRun();
  return (
    <Modal open onClose={onClose} label="Document details">
      <div className="stack-sm">
        <h2 className="modal-title">Details</h2>
        <label className="small" htmlFor="dt-title"><b>Title</b></label>
        <input id="dt-title" className="input" maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} />
        <label className="small" htmlFor="dt-folder"><b>Folder</b></label>
        <select id="dt-folder" className="input" value={folder} onChange={(e) => setFolder(e.target.value)}>
          {WRITING_FOLDERS.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
        </select>
        {folder === "SECONDARIES" && (<><label className="small" htmlFor="dt-school"><b>School</b></label><input id="dt-school" className="input" maxLength={80} value={school} onChange={(e) => setSchool(e.target.value)} /></>)}
        <label className="small" htmlFor="dt-limit"><b>Limit</b> <span className="text-muted">(optional)</span></label>
        <div className="row" style={{ gap: 8 }}>
          <input id="dt-limit" className="input" inputMode="numeric" style={{ maxWidth: 140 }} value={limit} onChange={(e) => setLimit(e.target.value.replace(/\D/g, ""))} />
          <select className="input" aria-label="Limit unit" value={unit} onChange={(e) => setUnit(e.target.value)}><option value="CHARS">Characters</option><option value="WORDS">Words</option></select>
        </div>
        {error && <Alert tone="danger">{error}</Alert>}
        <div className="row" style={{ justifyContent: "space-between", gap: 8, marginTop: 16, flexWrap: "wrap" }}>
          <button className="btn btn-ghost" style={{ color: "var(--danger)" }} onClick={onDelete}>Delete Document</button>
          <div className="row" style={{ gap: 8 }}>
            <button className="btn" onClick={onClose}>Cancel</button>
            <button className="btn btn-primary" disabled={busy} onClick={() => run(() => onSave({ title, folder, school, limitCount: limit ? Number(limit) : null, limitUnit: unit }))}>Save</button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
