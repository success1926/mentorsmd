"use client";

import "@/app/notebook.css";
import { useState } from "react";
import { Alert } from "@/components/ui";
import { firstName } from "@/lib/format";
import { PLAN_KEYS, PLAN_NOTE_MAX, type Plan, planFiles, planLabel, planProblem } from "@/lib/notebook/plan";
import { send } from "./api";
import Dialog from "./Dialog";
import { useRun } from "./dialogs";
import { TypeIcon } from "./icons";
import { toast } from "./toast";

// "What will you work on?": asked when buying a package or adding hours, and changed on the package page by either
// person. The answer starts files in the student's Notebook, shared with that mentor (lib/notebook/plan.ts).
export function PlanPicker({ plan, onChange, mentorFirst, label, had = [], showFiles = true }: { plan: Plan; onChange: (p: Plan) => void; mentorFirst: string; label: string; had?: string[]; showFiles?: boolean }) {
  const files = planFiles(plan.services.filter((s) => !had.includes(s)), mentorFirst).slice(had.length ? 1 : 0);
  return (
    <div className="stack" style={{ gap: 12 }}>
      <div className="stack-sm">
        <span className="field-label" id="plan-label">{label}</span>
        <div className="nb-chips" role="group" aria-labelledby="plan-label">
          {PLAN_KEYS.map((k) => {
            const on = plan.services.includes(k);
            return <button key={k} type="button" className="nb-chip" aria-pressed={on} onClick={() => onChange({ ...plan, services: on ? plan.services.filter((x) => x !== k) : [...plan.services, k] })}>{planLabel(k)}</button>;
          })}
        </div>
      </div>
      <label className="stack-sm">
        <span className="field-label">Anything Else They Should Know? (Optional)</span>
        <textarea className="input ph-no-capture" style={{ marginBottom: 0 }} rows={2} maxLength={PLAN_NOTE_MAX} value={plan.note || ""} placeholder="I have a first draft and want to submit by June 1." onChange={(e) => onChange({ ...plan, note: e.target.value })} />
      </label>
      {showFiles && plan.services.length > 0 && files.length > 0 && (
        <div className="nb-note stack-sm" style={{ alignItems: "flex-start", flexDirection: "column" }}>
          <span>{had.length ? "This adds to the Notebook you share:" : `We'll start these in your Notebook, shared with ${mentorFirst}:`}</span>
          <ul className="plan-files">{files.map((f) => <li key={f.title}><TypeIcon type={f.type} size={16} /> {f.title}</li>)}</ul>
        </div>
      )}
    </div>
  );
}

// The package page's card.
export function PlanCard({ order, isBuyer, open, onChanged }: { order: { id: string; planServices?: string[]; planNote?: string | null; buyer?: { id: string; name?: string } | null; seller?: { id: string; name?: string } | null }; isBuyer: boolean; open: boolean; onChanged: () => void }) {
  const services = order.planServices ?? [];
  const [edit, setEdit] = useState<Plan | null>(null);
  const { busy, error, run } = useRun();
  const mentor = firstName(order.seller?.name || "your mentor"), student = firstName(order.buyer?.name || "your student");
  const has = services.length > 0 || !!order.planNote;
  if (!has && !open) return null;
  const start = () => setEdit({ services, note: order.planNote || "" });
  return (
    <div className="card stack" style={{ gap: 14 }}>
      <div className="between"><b className="card-title">What You&apos;re Working On</b>{open && has && <button type="button" className="btn btn-sm btn-ghost" onClick={start}>Change</button>}</div>
      {has ? (
        <>
          {services.length > 0 && <div className="row-wrap" style={{ gap: 6 }}>{services.map((s) => <span key={s} className="badge badge-brand">{planLabel(s)}</span>)}</div>}
          {order.planNote && <p className="text-secondary ph-no-capture" style={{ whiteSpace: "pre-wrap" }}>{order.planNote}</p>}
        </>
      ) : (
        <div className="stack-sm">
          <span className="text-secondary">{isBuyer ? `Pick what you and ${mentor} will work on. We'll start the files for it in your Notebook, for both of you.` : `Pick what you and ${student} will work on. We'll start the files for it in their Notebook, for both of you.`}</span>
          <div><button type="button" className="btn btn-sm" onClick={start}>Pick What You&apos;ll Work On</button></div>
        </div>
      )}
      {open && (
        <div className="row-wrap">
          <a className="btn btn-sm btn-primary" href={isBuyer ? `/dashboard/notebook?shared=${order.seller?.id}` : `/dashboard/notebook?student=${order.buyer?.id}`}>Open the Notebook</a>
          {isBuyer && <a className="btn btn-sm" href={`/dashboard/notebook?with=${order.seller?.id}`}>Choose What {mentor} Can See</a>}
        </div>
      )}
      {edit && (
        <Dialog title="What You're Working On" size="m" onClose={() => setEdit(null)}
          foot={<><button type="button" className="btn" onClick={() => setEdit(null)}>Cancel</button><button type="button" className="btn btn-primary" disabled={busy || !!planProblem(edit)} onClick={() => run(async () => { const r = await send(`/api/orders/${order.id}/plan`, edit, "PATCH"); setEdit(null); onChanged(); toast(r.added ? `Saved. ${r.added} file${r.added === 1 ? "" : "s"} added to the Notebook.` : "Saved"); })}>{busy ? "Saving…" : "Save"}</button></>}>
          <PlanPicker plan={edit} onChange={setEdit} mentorFirst={mentor} label={`What Will You and ${isBuyer ? mentor : student} Work On?`} had={services} />
          <p className="small text-muted">Files already in the Notebook stay, even if you take something off this list.</p>
          {error && <Alert tone="danger">{error}</Alert>}
        </Dialog>
      )}
    </div>
  );
}
