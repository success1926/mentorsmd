"use client";

import Link from "next/link";
import { useState } from "react";
import { Icon, ICONS } from "@/components/ui";
import { RULES_CONTACT, RULES_COPY, RULES_ROWS, RULES_TITLE, boldParts, checkoutTick, type RulesRole } from "@/lib/onsiteRules";

// "Keep Everything on MentorsMD" (wording in lib/onsiteRules.ts): step 2 of
// signing up, the pop-up for people who joined before the rules
// (components/AccountGate.tsx), and the tick at checkout.

const ROW_ICON: Record<(typeof RULES_ROWS)[number]["key"], string> = {
  calls: ICONS.video,
  messages: ICONS.chat,
  writing: ICONS.pen,
  planning: ICONS.calendar,
  payment: "M3 6h18v12H3zM3 10h18",
};

const Bold = ({ text }: { text: string }) => <>{boldParts(text).map((p, i) => (p.bold ? <b key={i}>{p.text}</b> : p.text))}</>;

export function RulesPenalty({ role }: { role: RulesRole }) {
  const c = RULES_COPY[role];
  return (
    <div className="rules-penalty">
      <b className="rules-penalty-title">{c.penaltyTitle}</b>
      <div className="rules-penalty-items">
        {c.penalty.map((p) => (
          <div key={p.text}>
            {p.title && <b>{p.title}</b>}
            <span>{p.text}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function RulesContact() {
  return (
    <div className="rules-contact">
      <Icon d="M12 20.5a8.5 8.5 0 100-17 8.5 8.5 0 000 17zM6 6l12 12" size={22} />
      <span><b>{RULES_CONTACT.title}</b> {RULES_CONTACT.text}</span>
    </div>
  );
}

function RulesRows() {
  return (
    <ul className="rules-rows">
      {RULES_ROWS.map((r) => (
        <li key={r.key}>
          <Icon d={ROW_ICON[r.key]} size={22} />
          <div>
            <span><b>{r.label}:</b> {r.use}</span>
            <span className="text-secondary small">{r.not}</span>
          </div>
        </li>
      ))}
    </ul>
  );
}

// Four separate ticks; the button beside them stays locked until all are on.
export const RULES_TICKS = 4;
export const NO_TICKS: boolean[] = Array(RULES_TICKS).fill(false);
export const allTicked = (t: boolean[]) => t.length === RULES_TICKS && t.every(Boolean);

export function RulesTicks({ role, value, onChange }: { role: RulesRole; value: boolean[]; onChange: (v: boolean[]) => void }) {
  const doc = (href: string, label: string) => <Link href={href} target="_blank" className="link">{label}</Link>;
  const lines: React.ReactNode[] = [
    ...RULES_COPY[role].ticks.map((t) => <Bold key={t} text={t} />),
    <span key="docs">
      I agree to the {role === "SELLER" && <>{doc("/mentor-agreement", "Mentor Agreement")}, </>}
      {doc("/terms", "Terms of Service")}, {doc("/privacy", "Privacy Policy")} and {doc("/community-guidelines", "Community Guidelines")}.
    </span>,
  ];
  return (
    <div className="rules-ticks">
      {lines.map((l, i) => (
        <label key={i} className="check">
          <input type="checkbox" checked={!!value[i]} onChange={(e) => onChange(value.map((v, j) => (j === i ? e.target.checked : v)))} />
          <span>{l}</span>
        </label>
      ))}
    </div>
  );
}

export function TicksLeft({ value }: { value: boolean[] }) {
  const left = value.filter((v) => !v).length;
  return <span role="status" className="text-muted small rules-left">{left ? `Tick every box to continue. ${left} left.` : ""}</span>;
}

// The whole second step of signing up.
export function RulesStep({ role, submitLabel, busyLabel, busy, error, onBack, onAccept, children }: {
  role: RulesRole;
  submitLabel: string;
  busyLabel: string;
  busy: boolean;
  error?: string;
  onBack: () => void;
  onAccept: () => void;
  children?: React.ReactNode; // between the rules and the ticks
}) {
  const [ticks, setTicks] = useState(NO_TICKS);
  const ok = allTicked(ticks);
  return (
    <form className="rules-step" onSubmit={(e) => { e.preventDefault(); if (ok && !busy) onAccept(); }}>
      <div className="between">
        <button type="button" className="modal-back" disabled={busy} onClick={onBack}>← Back</button>
        <span className="text-muted small">Step 2 of 2</span>
      </div>
      <div className="stack-sm">
        <h1 className="auth-title" tabIndex={-1} ref={focusOnce}>{RULES_TITLE}</h1>
        <span className="text-secondary">{RULES_COPY[role].intro}</span>
      </div>
      <RulesPenalty role={role} />
      <RulesRows />
      <RulesContact />
      {children}
      <RulesTicks role={role} value={ticks} onChange={setTicks} />
      {error && <div role="alert" className="alert alert-danger">{error}</div>}
      <div className="stack-sm">
        <button className="btn btn-primary btn-lg btn-block" disabled={!ok || busy}>{busy ? busyLabel : submitLabel}</button>
        <TicksLeft value={ticks} />
      </div>
    </form>
  );
}
// The step replaces the form in place: start at its top, for screen readers too.
function focusOnce(el: HTMLHeadingElement | null) {
  if (!el) return;
  window.scrollTo(0, 0);
  el.focus({ preventScroll: true });
}

// Beside the Pay button: what happens if the work moves outside, and a tick.
export function CheckoutRules({ mentorFirst, checked, onChange }: { mentorFirst: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="stack-sm">
      <RulesPenalty role="BUYER" />
      <label className="check rules-check">
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span>{checkoutTick(mentorFirst)}</span>
      </label>
    </div>
  );
}
