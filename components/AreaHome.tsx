"use client";

// The pieces of the student, mentor and admin Home pages (styles: ar-* in
// app/styles/areas.css): the painted greeting with the next call, the
// "Needs Your Attention" lines, the list of packages that moves on by
// itself, and the dark numbers that count up.
import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { CountText, useCountUp } from "@/components/CountUp";
import { joinState, JOIN_OPENS_MINUTES_BEFORE } from "@/lib/calls";
import { fmtDateTime } from "@/lib/format";
import { hoursSummary, shortHours } from "@/lib/hours";

export function greeting(now = new Date()) {
  const h = now.getHours();
  return h < 12 ? "Good Morning" : h < 18 ? "Good Afternoon" : "Good Evening";
}

// Re-renders every 30 seconds, for the countdown and the Join button.
function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

export function AreaHero({ tone, title, sub, actions, side }: { tone: "lav" | "plum"; title: ReactNode; sub: ReactNode; actions?: ReactNode; side?: ReactNode }) {
  return (
    <section className={`ar-painted is-${tone} ar-hero`}>
      <div>
        <h1>{title}</h1>
        <p className="ar-hero-sub">{sub}</p>
        {actions && <div className="ar-hero-actions">{actions}</div>}
      </div>
      {side}
    </section>
  );
}

// The white card in the greeting: the next call with a countdown.
export function NextCallCard({ call, calendarHref, empty }: { call: any | null; calendarHref: string; empty: ReactNode }) {
  const now = useNow();
  if (!call) return <div className="ar-next"><span className="ar-next-k">Next Call</span>{empty}</div>;
  const left = Math.max(0, Math.ceil((new Date(call.startTime).getTime() - now) / 60_000));
  const mins = Math.round((new Date(call.endTime).getTime() - new Date(call.startTime).getTime()) / 60_000);
  const open = joinState(call) === "open";
  return (
    <div className="ar-next">
      <span className="ar-next-k">Next Call</span>
      <span className="ar-next-t">{call.withName}</span>
      <span className="ar-next-d">
        {fmtDateTime(call.startTime)}
        <br />
        {mins}-minute call · {call.kind === "INTRO" ? "Free intro call" : call.title}
      </span>
      {left > 0 ? (
        <div className="ar-count" role="img" aria-label={`Starts in ${Math.floor(left / 1440)} days, ${Math.floor((left % 1440) / 60)} hours and ${left % 60} minutes`}>
          <span><b>{Math.floor(left / 1440)}</b>days</span>
          <span><b>{Math.floor((left % 1440) / 60)}</b>hours</span>
          <span><b>{left % 60}</b>min</span>
        </div>
      ) : (
        <b style={{ margin: "8px 0" }}>Happening now</b>
      )}
      <div className="row-wrap">
        <Link href={`/calls/${call.id}`} className="btn btn-sm btn-primary">{open ? "Join Call" : "Call Page"}</Link>
        <Link href={calendarHref} className="btn btn-sm">Calendar</Link>
      </div>
      {!open && <span className="text-muted">Join opens {JOIN_OPENS_MINUTES_BEFORE} minutes before.</span>}
    </div>
  );
}

export function AreaHead({ title, href, link, note }: { title: string; href?: string; link?: string; note?: ReactNode }) {
  return (
    <div className="ar-head">
      <h2 className="ar-h">{title}</h2>
      {href && link ? <Link href={href} className="link">{link} <span aria-hidden="true">→</span></Link> : note}
    </div>
  );
}

export type AttentionLine = { key: string; tone: "" | "warn" | "danger" | "ok" | "pink"; title: ReactNode; sub?: ReactNode; subTone?: "warn"; actions: ReactNode };

export function AttentionList({ lines }: { lines: AttentionLine[] }) {
  return (
    <ul className="ar-att">
      {lines.map((l) => (
        <li key={l.key}>
          <span className={`ar-att-dot ${l.tone}`} aria-hidden="true" />
          <span className="ar-att-text">
            {l.title}
            {l.sub && <small className={l.subTone}>{l.sub}</small>}
          </span>
          <span className="ar-att-actions">{l.actions}</span>
        </li>
      ))}
    </ul>
  );
}

const ROW_MS = 5200;

// A list that moves to the next row by itself, with a thin line showing the
// time left; the panel shows the open row. Stops while the mouse or keyboard
// is on it or it's off screen, and never moves for reduced motion.
export function TimedList({ rows, label }: { rows: { key: string; title: ReactNode; body: ReactNode; sheet: ReactNode }[]; label: string }) {
  const [at, setAt] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const hold = useRef(false);
  const n = rows.length;
  const i = Math.min(at, Math.max(0, n - 1));

  useEffect(() => {
    if (n < 2 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let t = 0;
    let last = 0;
    let frame = 0;
    const run = (now: number) => {
      const d = last ? Math.min(now - last, 60) : 0;
      last = now;
      const r = box.current?.getBoundingClientRect();
      if (r && !hold.current && r.top < window.innerHeight * 0.85 && r.bottom > 0) t += d;
      rowRef.current?.style.setProperty("--p", String(Math.min(1, t / ROW_MS)));
      if (t > ROW_MS) return setAt((i + 1) % n);
      frame = requestAnimationFrame(run);
    };
    frame = requestAnimationFrame(run);
    return () => cancelAnimationFrame(frame);
  }, [i, n]);

  if (!n) return null;
  return (
    <div
      ref={box}
      className="ar-timed"
      role="group"
      aria-label={label}
      onMouseEnter={() => (hold.current = true)}
      onMouseLeave={() => (hold.current = false)}
      onFocus={(e) => {
        // A mouse click focuses a button too; the mouse rule covers that.
        if (e.target.matches(":focus-visible")) hold.current = true;
      }}
      onBlur={() => (hold.current = !!box.current?.matches(":hover"))}
    >
      <div>
        {rows.map((r, k) => (
          <div key={r.key} ref={k === i ? rowRef : undefined} className={`ar-timed-row${k === i ? " is-on" : ""}`}>
            <button type="button" aria-expanded={k === i} onClick={() => setAt(k)}>{r.title}</button>
            {k === i && <div className="ar-timed-in">{r.body}</div>}
          </div>
        ))}
      </div>
      <div className="ar-painted is-lav ar-timed-panel">
        <div key={rows[i].key} className="ar-sheet">{rows[i].sheet}</div>
      </div>
    </div>
  );
}

// The white sheet for one package: hours used as a ring, then the newest
// entries of its hours log (voided ones left out).
export function PackageSheet({ p, extra }: { p: any; extra?: ReactNode }) {
  const h = hoursSummary(p);
  const log = ((p.hourEntries || []) as any[])
    .filter((e) => !e.voidedAt)
    .sort((a, b) => new Date(b.workDate || b.createdAt).getTime() - new Date(a.workDate || a.createdAt).getTime())
    .slice(0, 3);
  const pct = h.purchased ? Math.min(100, (h.used / h.purchased) * 100) : 0;
  return (
    <>
      <div className="ar-ring">
        <svg viewBox="0 0 100 100" aria-hidden="true">
          <circle cx="50" cy="50" r="43" />
          <circle className={`v${pct ? "" : " is-zero"}`} cx="50" cy="50" r="43" pathLength={100} strokeDasharray="100" strokeDashoffset={100 - pct} />
        </svg>
        <div>
          <b>{shortHours(h.used)} of {shortHours(h.purchased)}</b>
          <span>used so far · {shortHours(h.left)} left</span>
        </div>
      </div>
      {log.length === 0 && <div className="ar-log" style={{ gridTemplateColumns: "1fr" }}><span>No hours logged yet.</span></div>}
      {log.map((e) => (
        <div key={e.id} className="ar-log">
          <span>{new Date(e.workDate || e.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</span>
          <span>{e.note || (e.type === "CALL" ? "Call" : "Written work")}</span>
          <b>{shortHours(e.minutes)}</b>
        </div>
      ))}
      {extra}
    </>
  );
}

// The dark band of numbers that count up the first time they're seen.
export function NumbersBand({ title, lines, note }: { title: string; lines: { label: string; value: string; note?: string; still?: boolean }[]; note?: ReactNode }) {
  const [ref, t] = useCountUp<HTMLElement>();
  return (
    <section ref={ref as any} className="ar-nums">
      <h2 className="ar-h">{title}</h2>
      {lines.map((l) => (
        <div key={l.label} className="ar-nums-line">
          <span>{l.label}{l.note && <small>{l.note}</small>}</span>
          <b>{l.still ? l.value : <CountText text={l.value} t={t} />}</b>
        </div>
      ))}
      {note && <div className="ar-nums-note">{note}</div>}
    </section>
  );
}
