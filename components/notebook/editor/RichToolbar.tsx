"use client";

import type { Editor } from "@tiptap/core";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useCanPrint } from "../canPrint";
import Dialog from "../Dialog";
import { toast } from "../toast";
import { INKS, LINE_SPACING, MARKERS, type LineSpacing, type Align, type Ink, type Marker, type TextSize } from "@/lib/notebook/rich";
import { findFor, findState, findStep, replaceAll, replaceOne } from "./findWords";
import { printDoc } from "./printDoc";
import { alignOf, clearLook, indent, markOf, setAlign, setLink, setMark, setSpacing, spacingOf } from "./richMarks";
import "./richText.css";

// The Word-style toolbar on top of an essay or document. Each button's
// tooltip has its shortcut; Ctrl or Cmd + / lists them all. When there isn't room, the less-used buttons move into More.

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const mac = () => typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
// "mod+shift+7" as people see it: ⌘⇧7 on a Mac, Ctrl+Shift+7 elsewhere.
function keys(k: string) {
  const m = mac();
  return k.split("+").map((x) => (x === "mod" ? (m ? "⌘" : "Ctrl") : x === "shift" ? (m ? "⇧" : "Shift") : x === "alt" ? (m ? "⌥" : "Alt") : x.toUpperCase())).join(m ? "" : "+");
}

const P: Record<string, string> = {
  undo: "M9 7 5 11l4 4M5 11h9a5 5 0 0 1 0 10h-3", redo: "M15 7l4 4-4 4M19 11h-9a5 5 0 0 0 0 10h3",
  ul: "M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01", ol: "M10 6h10M10 12h10M10 18h10M4 4.5 5.5 4v4M4 14.2c0-1.6 2.6-1.4 2.6 0 0 .9-2.6 2.4-2.6 2.4h2.8",
  task: "M4 6l1.5 1.5L8 5M4 14l1.5 1.5L8 13M12 7h8M12 15h8", in: "M4 5h16M4 19h16M11 10h9M11 14h9M4 9.5 7 12l-3 2.5", out: "M4 5h16M4 19h16M11 10h9M11 14h9M7 9.5 4 12l3 2.5",
  left: "M4 6h16M4 10h10M4 14h16M4 18h10", center: "M4 6h16M7 10h10M4 14h16M7 18h10", right: "M4 6h16M10 10h10M4 14h16M10 18h10", justify: "M4 6h16M4 10h16M4 14h16M4 18h16",
  link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1", clear: "M6 5h12M12 5 9.5 19M4 20 20 4", comment: "M4 5h16v11h-8l-4 3.5V16H4z",
  find: "M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.5 15.5 21 21", print: "M7 9V4h10v5M7 17H4v-7h16v7h-3M7 14h10v6H7z", table: "M4 5h16v14H4zM4 10h16M4 14.5h16M10 5v14M15 5v14", space: "M11 6h9M11 12h9M11 18h9M5 5v14M3 7l2-2 2 2M3 17l2 2 2-2",
  keys: "M3 7h18v10H3zM7 11h.01M11 11h.01M15 11h.01M8 14h8",
};
function Ic({ d, size = 17 }: { d: string; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
}

// A button that opens a small panel under it. The panel sits on top of the page (fixed), so nothing cuts it off.
function Drop({ label, title, active, children, wide }: { label: ReactNode; title: string; active?: boolean; children: (close: () => void) => ReactNode; wide?: boolean }) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    if (!open || !btn.current) return setAt(null);
    const place = () => {
      const r = btn.current!.getBoundingClientRect(), w = pop.current?.offsetWidth ?? 220, h = pop.current?.offsetHeight ?? 0;
      setAt({ left: Math.max(8, Math.min(r.left, window.innerWidth - w - 8)), top: r.bottom + 6 + h > window.innerHeight && r.top - h - 6 > 0 ? r.top - h - 6 : r.bottom + 6 });
    };
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => { window.removeEventListener("scroll", place, true); window.removeEventListener("resize", place); };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => !pop.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); setOpen(false); btn.current?.focus(); } };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc, true);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc, true); };
  }, [open]);
  return (
    <>
      <button ref={btn} type="button" className={`rx-b rx-drop${wide ? " wide" : ""}`} title={title} aria-label={title} aria-haspopup="true" aria-expanded={open} aria-pressed={active} onMouseDown={(e) => e.preventDefault()} onClick={() => setOpen(!open)}>
        {label}<svg className="rx-car" width="9" height="9" viewBox="0 0 10 10" aria-hidden="true"><path d="M1.5 3.5 5 7l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" /></svg>
      </button>
      {open && typeof document !== "undefined" && createPortal(
        <div ref={pop} className="rx-pop" role="menu" aria-label={title} style={at ? { left: at.left, top: at.top } : { visibility: "hidden" }}>{children(() => setOpen(false))}</div>,
        btn.current?.closest("dialog") ?? document.body,
      )}
    </>
  );
}

function Swatches({ kind, value, onPick }: { kind: "ink" | "hl"; value: string | null; onPick: (v: string | null) => void }) {
  const list = kind === "ink" ? INKS : MARKERS;
  return (
    <div className="rx-sw">
      <button type="button" className={`rx-none${value ? "" : " on"}`} onMouseDown={(e) => e.preventDefault()} onClick={() => onPick(null)}>{kind === "ink" ? "Standard Color" : "No Highlight"}</button>
      <div className="rx-dots">
        {list.map((c) => <button key={c} type="button" className={`rx-dot ${kind}-${c}`} aria-pressed={value === c} aria-label={cap(c)} title={cap(c)} onMouseDown={(e) => e.preventDefault()} onClick={() => onPick(c)} />)}
      </div>
    </div>
  );
}

function LinkBox({ editor, close }: { editor: Editor; close: () => void }) {
  const was = (editor.getAttributes("link").href as string | undefined) ?? "";
  const [u, setU] = useState(was);
  const go = (v: string) => {
    if (!setLink(editor, v)) return toast("That doesn’t look like a web address.", { error: true });
    close();
  };
  return (
    <form className="rx-link" onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); go(u); }}>
      <input autoFocus aria-label="Web address" placeholder="Paste a web address" value={u} onChange={(e) => setU(e.target.value)} data-nocount />
      <div className="nb-btns">
        {was && <button type="button" className="btn btn-ghost btn-sm" onClick={() => go("")}>Remove Link</button>}
        <button type="submit" className="btn btn-primary btn-sm" disabled={!u.trim()}>Add Link</button>
      </div>
    </form>
  );
}

// Outside a table: pick its size. Inside one: change it.
function TableMenu({ editor, close }: { editor: Editor; close: () => void }) {
  const [at, setAt] = useState<[number, number]>([0, 0]);
  const go = (run: (c: ReturnType<Editor["chain"]>) => { run: () => boolean }) => { run(editor.chain().focus()).run(); close(); };
  if (editor.isActive("table")) {
    const rows: [string, () => void][] = [
      ["Insert Row Above", () => go((c) => c.addRowBefore())], ["Insert Row Below", () => go((c) => c.addRowAfter())],
      ["Insert Column Left", () => go((c) => c.addColumnBefore())], ["Insert Column Right", () => go((c) => c.addColumnAfter())],
      ["Header Row On or Off", () => go((c) => c.toggleHeaderRow())],
      ["Delete Row", () => go((c) => c.deleteRow())], ["Delete Column", () => go((c) => c.deleteColumn())], ["Delete Table", () => go((c) => c.deleteTable())],
    ];
    return <div className="rx-list">{rows.map(([n, run]) => <button key={n} type="button" className="rx-b wide" onMouseDown={(e) => e.preventDefault()} onClick={run}>{n}</button>)}</div>;
  }
  return (
    <div className="rx-grid" onMouseLeave={() => setAt([0, 0])}>
      <div>
        {Array.from({ length: 36 }, (_, i) => { const r = Math.floor(i / 6) + 1, c = (i % 6) + 1; return (
          <button key={i} type="button" className={r <= at[0] && c <= at[1] ? "on" : ""} aria-label={`${r} by ${c} table`} onMouseDown={(e) => e.preventDefault()} onMouseEnter={() => setAt([r, c])} onFocus={() => setAt([r, c])} onClick={() => go((x) => x.insertTable({ rows: r, cols: c, withHeaderRow: r > 1 }))} />
        ); })}
      </div>
      <span>{at[0] ? `${at[0]} ${at[0] === 1 ? "row" : "rows"}, ${at[1]} ${at[1] === 1 ? "column" : "columns"}` : "Pick a size"}</span>
    </div>
  );
}

function FindBar({ editor, again, onClose }: { editor: Editor; again: number; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [to, setTo] = useState("");
  const [exact, setExact] = useState(false);
  const box = useRef<HTMLInputElement>(null);
  // Opened with words picked: those are what to find.
  useEffect(() => {
    const { from, to: end } = editor.state.selection, picked = editor.state.doc.textBetween(from, end, "\n");
    if (picked && picked.length < 200 && !picked.includes("\n")) { setQ(picked); findFor(editor, picked, exact); }
    box.current?.focus();
    box.current?.select();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [again, editor]);
  useEffect(() => () => { if (!editor.isDestroyed) findFor(editor, "", false); }, [editor]);
  const f = findState(editor), n = f.hits.length;
  // Nothing left to find turns the buttons off, and the one just pressed drops the cursor: back to the box, so Esc closes.
  useEffect(() => {
    const a = document.activeElement;
    if (!n && (a === document.body || a?.matches(".rx-find button"))) box.current?.focus();
  }, [n]);
  const look = (v: string, ex = exact) => { setQ(v); findFor(editor, v, ex); };
  return (
    <div className="rx-find" role="search" aria-label="Find and Replace" onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } }}>
      <span className="rx-findbox">
        <input ref={box} aria-label="Find" placeholder="Find" value={q} data-nocount onChange={(e) => look(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); findStep(editor, e.shiftKey ? -1 : 1); } }} />
        <span role="status">{q ? (n ? `${f.at + 1} of ${n}` : "None") : ""}</span>
      </span>
      <button type="button" className="rx-b" aria-label="Previous Match" title="Previous Match" disabled={!n} onClick={() => findStep(editor, -1)}>↑</button>
      <button type="button" className="rx-b" aria-label="Next Match" title="Next Match" disabled={!n} onClick={() => findStep(editor, 1)}>↓</button>
      <input aria-label="Replace With" placeholder="Replace with" value={to} data-nocount onChange={(e) => setTo(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); replaceOne(editor, to); } }} />
      <button type="button" className="rx-b wide" disabled={!n} onClick={() => replaceOne(editor, to)}>Replace</button>
      <button type="button" className="rx-b wide" disabled={!n} onClick={() => { const k = replaceAll(editor, to); toast(`Replaced ${k} ${k === 1 ? "match" : "matches"}.`); }}>Replace All</button>
      <label><input type="checkbox" checked={exact} onChange={(e) => { setExact(e.target.checked); look(q, e.target.checked); }} /> Match Case</label>
      <span className="rx-grow" />
      <button type="button" className="rx-b" aria-label="Close Find and Replace" title="Close" onClick={onClose}>✕</button>
    </div>
  );
}

export type ToolbarProps = {
  editor: Editor;
  editable: boolean;
  levels: (1 | 2 | 3)[];
  onComment?: () => void;
  end?: ReactNode; // what the page adds on the right (comments, full screen)
};

export default function RichToolbar({ editor, editable, levels, onComment, end }: ToolbarProps) {
  const [help, setHelp] = useState(false);
  const [linking, setLinking] = useState(false);
  const [finding, setFinding] = useState(0); // counts up, so the shortcut puts the cursor back in the box
  const canPrint = useCanPrint();
  const live = useRef({ onComment, editable, canPrint });
  live.current = { onComment, editable, canPrint };

  // The shortcuts TipTap doesn't have. By key position (code), because ⌥ types another letter on a Mac.
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod || e.defaultPrevented) return;
      const inside = editor.view.dom.contains(e.target as Node) || e.target === editor.view.dom;
      const stop = () => { e.preventDefault(); e.stopPropagation(); };
      if (e.altKey && e.code === "KeyM" && live.current.onComment && (inside || !live.current.editable || document.activeElement === document.body)) {
        stop();
        return live.current.onComment();
      }
      if (!inside || !live.current.editable) return;
      if (e.altKey) {
        if (e.code === "Digit0") { stop(); editor.chain().focus().setParagraph().run(); }
        return;
      }
      if ((!e.shiftKey && e.code === "KeyF") || (e.ctrlKey && !e.metaKey && !e.shiftKey && e.code === "KeyH")) { stop(); return setFinding((n) => n + 1); }
      if (!e.shiftKey && e.code === "KeyP" && live.current.canPrint) { stop(); return printDoc(editor.getHTML()); }
      if (e.code === "Slash") { stop(); setHelp(true); }
      else if (!e.shiftKey && e.code === "KeyK") { stop(); setLinking(true); }
      else if (!e.shiftKey && e.code === "Backslash") { stop(); clearLook(editor); }
      else if (!e.shiftKey && e.code === "BracketRight") { stop(); indent(editor, 1); }
      else if (!e.shiftKey && e.code === "BracketLeft") { stop(); indent(editor, -1); }
      else if (e.shiftKey && e.code === "KeyH") { stop(); setMark(editor, "marker", markOf(editor, "marker") ? null : "yellow"); }
      else if (e.shiftKey && e.code === "KeyL") { stop(); setAlign(editor, null); }
      else if (e.shiftKey && e.code === "KeyE") { stop(); setAlign(editor, "center"); }
      else if (e.shiftKey && e.code === "KeyR") { stop(); setAlign(editor, "right"); }
    };
    document.addEventListener("keydown", on, true);
    return () => document.removeEventListener("keydown", on, true);
  }, [editor]);

  const c = () => editor.chain().focus();
  const b = (label: string, k: string, on: boolean | undefined, run: () => void, body: ReactNode, off = false, extra = "") => (
    <button key={label} type="button" className={`rx-b${extra}`} aria-label={label} title={k ? `${label} (${keys(k)})` : label} aria-pressed={on} disabled={off} onMouseDown={(e) => e.preventDefault()} onClick={run}>{body}</button>
  );
  const level = levels.find((l) => editor.isActive("heading", { level: l })) ?? 0;
  const NAMES: Record<number, string> = levels.includes(1) ? { 1: "Title", 2: "Heading", 3: "Small Heading" } : { 2: "Heading", 3: "Small Heading" };
  const ink = markOf(editor, "ink"), hl = markOf(editor, "marker"), size = markOf(editor, "textSize"), al = alignOf(editor);
  const setStyle = (l: number) => (l ? c().setHeading({ level: l as 1 | 2 | 3 }).run() : c().setParagraph().run());
  const sizes = (
    <select className="rx-sel" aria-label="Text Size" title="Text Size" value={size ?? ""} onChange={(e) => setMark(editor, "textSize", (e.target.value || null) as TextSize | null)}>
      <option value="small">Small</option><option value="">Normal Size</option><option value="large">Large</option><option value="huge">Huge</option>
    </select>
  );
  const aligns = (done?: () => void) => ([["", "Align Left", "left", "mod+shift+l"], ["center", "Center", "center", "mod+shift+e"], ["right", "Align Right", "right", "mod+shift+r"], ["justify", "Justify", "justify", ""]] as const).map(([v, label, d, k]) =>
    b(label, k, (al ?? "") === v, () => { setAlign(editor, (v || null) as Align | null); done?.(); }, <Ic d={P[d]!} />));
  const space = spacingOf(editor);
  const spaces = (done?: () => void) => ([["", "Standard"], ["100", "Single"], ["115", "1.15"], ["150", "1.5"], ["200", "Double"]] as const).map(([v, label]) =>
    <button key={v} type="button" className={`rx-b wide${(space ?? "") === v ? " on" : ""}`} aria-pressed={(space ?? "") === v} title={v ? `Line spacing ${LINE_SPACING[v as LineSpacing]}` : "Line spacing the document came with"} onMouseDown={(e) => e.preventDefault()} onClick={() => { setSpacing(editor, (v || null) as LineSpacing | null); done?.(); }}>{label}</button>);
  const table = <Drop title="Table" active={editor.isActive("table")} label={<Ic d={P.table!} />}>{(close) => <TableMenu editor={editor} close={close} />}</Drop>;
  const find = (done?: () => void) => b("Find and Replace", "mod+f", undefined, () => { done?.(); setFinding((n) => n + 1); }, <Ic d={P.find!} />);
  const print = canPrint && b("Print", "mod+p", undefined, () => printDoc(editor.getHTML()), <Ic d={P.print!} />);
  const dents = () => [b("Indent Less", "mod+[", undefined, () => indent(editor, -1), <Ic d={P.out!} />), b("Indent More", "mod+]", undefined, () => indent(editor, 1), <Ic d={P.in!} />)];
  const clear = b("Clear Formatting", "mod+\\", undefined, () => clearLook(editor), <span className="rx-tx">T<i>x</i></span>);
  const help1 = (label?: boolean, done?: () => void) => <button type="button" className={`rx-b${label ? " wide" : ""}`} aria-label="Keyboard Shortcuts" title={`Keyboard Shortcuts (${keys("mod+/")})`} onMouseDown={(e) => e.preventDefault()} onClick={() => { done?.(); setHelp(true); }}><Ic d={P.keys!} />{label && " Keyboard Shortcuts"}</button>;
  return (
    <div className="rx-wrap">
      <div className="rx" role="toolbar" aria-label="Writing Tools">
        {editable && (
          <>
            {b("Undo", "mod+z", undefined, () => c().undo().run(), <Ic d={P.undo!} />, !editor.can().undo())}
            {b("Redo", "mod+shift+z", undefined, () => c().redo().run(), <Ic d={P.redo!} />, !editor.can().redo())}
            <span className="rx-sep" />
            <select className="rx-sel" aria-label="Text Style" title="Text Style" value={level} onChange={(e) => setStyle(Number(e.target.value))}>
              <option value={0}>Normal</option>
              {levels.map((l) => <option key={l} value={l}>{NAMES[l]}</option>)}
            </select>
            <span className="rx-x">{sizes}</span>
            <span className="rx-sep" />
            {b("Bold", "mod+b", editor.isActive("bold"), () => c().toggleBold().run(), <b>B</b>)}
            {b("Italic", "mod+i", editor.isActive("italic"), () => c().toggleItalic().run(), <i className="rx-serif">I</i>)}
            {b("Underline", "mod+u", editor.isActive("underline"), () => c().toggleUnderline().run(), <u>U</u>)}
            <span className="rx-x">{b("Strikethrough", "mod+shift+s", editor.isActive("strike"), () => c().toggleStrike().run(), <s>S</s>)}</span>
            <Drop title="Text Color" active={!!ink} label={<span className={`rx-a${ink ? ` ink-${ink}` : ""}`}>A</span>}>{(close) => <Swatches kind="ink" value={ink} onPick={(v) => { setMark(editor, "ink", v as Ink | null); close(); }} />}</Drop>
            <Drop title={`Highlight (${keys("mod+shift+h")})`} active={!!hl} label={<span className={`rx-h hl-${hl ?? "yellow"}`}>A</span>}>{(close) => <Swatches kind="hl" value={hl} onPick={(v) => { setMark(editor, "marker", v as Marker | null); close(); }} />}</Drop>
            <span className="rx-sep" />
            {b("Checklist", "mod+shift+9", editor.isActive("taskList"), () => c().toggleTaskList().run(), <Ic d={P.task!} />)}
            {b("Bulleted List", "mod+shift+8", editor.isActive("bulletList"), () => c().toggleBulletList().run(), <Ic d={P.ul!} />)}
            {b("Numbered List", "mod+shift+7", editor.isActive("orderedList"), () => c().toggleOrderedList().run(), <Ic d={P.ol!} />)}
            {table}
            <span className="rx-x">{dents()}</span>
            <span className="rx-x"><Drop title="Align" active={!!al} label={<Ic d={P[al ?? "left"]!} />}>{(close) => <div className="rx-row">{aligns(close)}</div>}</Drop><Drop title="Line Spacing" active={!!space} label={<Ic d={P.space!} />}>{(close) => <div className="rx-list">{spaces(close)}</div>}</Drop></span>
            <span className="rx-x">
              <span className="rx-sep" />
              {b("Link", "mod+k", editor.isActive("link"), () => setLinking(true), <Ic d={P.link!} />)}
              {clear}
              {find()}{print}
            </span>
            <span className="rx-more">
              <Drop title="More Tools" label={<span className="rx-dots3">More</span>} wide>
                {(close) => (
                  <div className="rx-morepop">
                    <label>Size {sizes}</label>
                    <div className="rx-row">{b("Strikethrough", "mod+shift+s", editor.isActive("strike"), () => c().toggleStrike().run(), <s>S</s>)}{dents()}{b("Link", "mod+k", editor.isActive("link"), () => { close(); setLinking(true); }, <Ic d={P.link!} />)}{clear}</div>
                    <div className="rx-row">{aligns(close)}{find(close)}{print}</div>
                    <div className="rx-row" role="group" aria-label="Line Spacing">{spaces(close)}</div>
                    {help1(true, close)}
                  </div>
                )}
              </Drop>
            </span>
          </>
        )}
        {onComment && <>{editable && <span className="rx-sep" />}<button type="button" className="rx-b wide strong" aria-label="Comment" title={`Comment (${keys("mod+alt+m")})`} onMouseDown={(e) => e.preventDefault()} onClick={onComment}><Ic d={P.comment!} size={15} /><span className="rx-lab">Comment</span></button></>}
        {editable && <span className="rx-x">{help1()}</span>}
        {end && <><span className="rx-grow" />{end}</>}
      </div>
      {finding > 0 && editable && <FindBar editor={editor} again={finding} onClose={() => { findFor(editor, "", false); setFinding(0); editor.commands.focus(); }} />}
      {linking && (
        <Dialog title="Link" onClose={() => setLinking(false)}><LinkBox editor={editor} close={() => setLinking(false)} /></Dialog>
      )}
      {help && <Shortcuts title={levels.includes(1)} comment={!!onComment} print={canPrint} onClose={() => { setHelp(false); editor.commands.focus(); }} />}
    </div>
  );
}

function Shortcuts({ title, comment, print, onClose }: { title?: boolean; comment: boolean; print: boolean; onClose: () => void }) {
  const groups: [string, [string, string][]][] = [
    ["Text", [["Bold", "mod+b"], ["Italic", "mod+i"], ["Underline", "mod+u"], ["Strikethrough", "mod+shift+s"], ["Highlight", "mod+shift+h"], ["Link", "mod+k"], ["Clear Formatting", "mod+\\"]]],
    ["Paragraph", [["Normal", "mod+alt+0"], ...(title ? [["Title", "mod+alt+1"] as [string, string]] : []), ["Heading", "mod+alt+2"], ["Small Heading", "mod+alt+3"], ["Numbered List", "mod+shift+7"], ["Bulleted List", "mod+shift+8"], ["Checklist", "mod+shift+9"], ["Indent More", "mod+]"], ["Indent Less", "mod+["], ["Align Left", "mod+shift+l"], ["Center", "mod+shift+e"], ["Align Right", "mod+shift+r"]]],
    ["Editing", [["Undo", "mod+z"], ["Redo", "mod+shift+z"], ["Find and Replace", "mod+f"], ...(print ? [["Print", "mod+p"] as [string, string]] : []), ...(comment ? [["Comment", "mod+alt+m"] as [string, string]] : []), ["Keyboard Shortcuts", "mod+/"]]],
  ];
  return (
    <Dialog title="Keyboard Shortcuts" size="m" onClose={onClose}>
      <div className="rx-keys">
        {groups.map(([g, list]) => (
          <section key={g}>
            <h3>{g}</h3>
            <dl>{list.map(([n, k]) => <div key={n}><dt>{n}</dt><dd><kbd>{keys(k)}</kbd></dd></div>)}</dl>
          </section>
        ))}
      </div>
    </Dialog>
  );
}
