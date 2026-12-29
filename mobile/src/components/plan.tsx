// "What are you buying hours for?" on the phone: asked before paying for a package or adding hours, and changed on the
// package page. The website starts the files for it in the student's Notebook, shared with that mentor.
import { useState } from "react";
import { View } from "react-native";
import { api, errorText } from "../lib/api";
import { useOverlay } from "../lib/overlay";
import { openSite } from "../lib/site";
import { ErrText } from "./mentorSheets";
import { Btn, Card, Chip, Chips, FChip, Field, FieldLabel, H, Note, Small, TT } from "./ui";

export type Plan = { services: string[]; note: string };
// The same list as the website (lib/options.ts SERVICES, lib/notebook/plan.ts).
const WORK: [string, string][] = [
  ["PERSONAL_STATEMENT", "Personal Statement"],
  ["SECONDARIES", "Secondaries"],
  ["ACTIVITIES", "Activities & Experiences"],
  ["MMI", "MMI Prep"],
  ["TRADITIONAL_INTERVIEW", "Traditional Interview Prep"],
  ["SCHOOL_LIST", "School List & Strategy"],
  ["MCAT", "MCAT Tutoring"],
  ["REAPPLICANT", "Reapplicant Review"],
  ["OTHER", "Something Else"],
];
export const planLabel = (k: string) => WORK.find((w) => w[0] === k)?.[1] || k;
export const isWork = (k?: string | null): k is string => !!k && WORK.some((w) => w[0] === k);
export function planProblem(p: Plan): string | null {
  if (!p.services.length) return "Pick at least one thing you’ll work on.";
  if (p.services.includes("OTHER") && !p.note.trim()) return "Tell your mentor what “Something Else” is.";
  return null;
}

export function PlanPicker({ plan, onChange, label }: { plan: Plan; onChange: (p: Plan) => void; label: string }) {
  return (
    <View style={{ gap: 10 }}>
      <FieldLabel>{label}</FieldLabel>
      <Chips>
        {WORK.map(([k, l]) => {
          const on = plan.services.includes(k);
          return <FChip key={k} label={l} on={on} onPress={() => onChange({ ...plan, services: on ? plan.services.filter((x) => x !== k) : [...plan.services, k] })} />;
        })}
      </Chips>
      <Field label="Anything Else They Should Know? (Optional)" value={plan.note} onChange={(note) => onChange({ ...plan, note: note.slice(0, 600) })} multiline placeholder="I have a first draft and want to submit by June 1." />
    </View>
  );
}

type PlanOrder = { id: string; planServices?: string[]; planNote?: string | null };
// The package page's card, for both people.
export function PlanCard({ order, them, student, open, onChanged }: { order: PlanOrder; them: string; student: boolean; open: boolean; onChanged: () => void }) {
  const { openSheet } = useOverlay();
  const services = order.planServices || [];
  const has = services.length > 0 || !!order.planNote;
  if (!has && !open) return null;
  return (
    <Card>
      <TT>What You’re Working On</TT>
      {services.length ? <Chips>{services.map((s) => <Chip key={s} label={planLabel(s)} />)}</Chips> : null}
      {order.planNote ? <Note>{order.planNote}</Note> : null}
      {!has ? <Note>Pick what you and {them} will work on. We’ll start the files for it in {student ? "your" : "their"} Notebook, for both of you.</Note> : null}
      {open ? (
        <>
          <Btn sm kind={has ? "line" : "dark"} label={has ? "Change" : "Pick What You’ll Work On"} onPress={() => openSheet(() => <PlanSheet order={order} them={them} onSaved={onChanged} />)} />
          <Btn sm kind={has ? "dark" : "line"} label="Open the Notebook" onPress={() => openSite("/dashboard/notebook")} />
        </>
      ) : null}
    </Card>
  );
}
function PlanSheet({ order, them, onSaved }: { order: PlanOrder; them: string; onSaved: () => void }) {
  const { closeSheet, toast } = useOverlay();
  const [plan, setPlan] = useState<Plan>({ services: order.planServices || [], note: order.planNote || "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    const missing = planProblem(plan);
    if (missing) return setError(missing);
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ added: number }>(`/api/orders/${order.id}/plan`, { method: "PATCH", body: plan });
      closeSheet();
      toast(r.added ? `Saved. ${r.added} file${r.added === 1 ? "" : "s"} added to the Notebook.` : "Saved");
      onSaved();
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  };
  return (
    <>
      <H>What You’re Working On</H>
      <PlanPicker plan={plan} onChange={setPlan} label={`What Will You and ${them} Work On?`} />
      <Small>Files already in the Notebook stay, even if you take something off this list.</Small>
      <ErrText>{error}</ErrText>
      <Btn kind="dark" label={busy ? "Saving…" : "Save"} disabled={busy} onPress={save} />
      <Btn kind="line" label="Cancel" onPress={closeSheet} />
    </>
  );
}
