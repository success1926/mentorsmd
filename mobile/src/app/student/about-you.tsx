import { useNavigation, usePreventRemove } from "expo-router";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { useConfirm } from "../../components/mentorSheets";
import { Btn, Chips, FChip, Field, FieldLabel, Hdr, LoadError, Loading, Note, Screen, Select, Small } from "../../components/ui";
import { api, errorText, useApi } from "../../lib/api";
import { useOverlay } from "../../lib/overlay";
import { useColors } from "../../lib/theme";

// Same lists as the website's lib/studentProfile.ts.
const NONE = "Not set";
const YEARS: [string, string][] = [["2026", "2026"], ["2027", "2027"], ["2028_PLUS", "2028 or later"]];
const STAGES: [string, string][] = [["SCHOOL_LIST", "Building My School List"], ["PERSONAL_STATEMENT", "Personal Statement"], ["PRIMARIES", "Primaries"], ["SECONDARIES", "Secondaries"], ["INTERVIEWS", "Interviews"], ["WAITLISTED", "Waitlisted"], ["REAPPLYING", "Reapplying"]];
const DEGREES: [string, string][] = [["MD", "MD"], ["DO", "DO"], ["BOTH", "MD and DO"]];
const HELP: [string, string][] = [["PERSONAL_STATEMENT", "Personal Statement"], ["SECONDARIES", "Secondaries"], ["ACTIVITIES", "Activities & Experiences"], ["MMI", "MMI Prep"], ["TRADITIONAL_INTERVIEW", "Traditional Interview Prep"], ["SCHOOL_LIST", "School List & Strategy"], ["MCAT", "MCAT Tutoring"], ["REAPPLICANT", "Reapplicant Review"]];
const label = (list: [string, string][], v: string | null) => list.find((x) => x[0] === v)?.[1] || NONE;
const value = (list: [string, string][], l: string) => list.find((x) => x[1] === l)?.[0] || null;

type Profile = { applyYear: string | null; stage: string | null; degree: string | null; school: string | null; helpWith: string[]; about: string | null };

// About you (/api/me/student-profile): only mentors you work with see it.
export default function AboutYou() {
  const c = useColors();
  const { toast } = useOverlay();
  const q = useApi<{ profile: Profile }>("/api/me/student-profile");
  const [p, setP] = useState<Profile | null>(null);
  const [saved, setSaved] = useState<Profile | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!q.data || p) return;
    setP(q.data.profile);
    setSaved(q.data.profile);
  }, [q.data, p]);
  // Back with changes that aren't saved: ask first.
  const navigation = useNavigation();
  const confirm = useConfirm();
  usePreventRemove(!!p && JSON.stringify(p) !== JSON.stringify(saved), ({ data }) =>
    confirm({ title: "Leave Without Saving?", body: "Your changes to this page aren’t saved yet.", confirmLabel: "Leave Without Saving", cancelLabel: "Keep Editing", danger: true, onConfirm: () => navigation.dispatch(data.action) })
  );
  const set = (patch: Partial<Profile>) => setP((x) => (x ? { ...x, ...patch } : x));
  const save = async () => {
    if (!p) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ profile: Profile }>("/api/me/student-profile", { method: "PATCH", body: { ...p, school: p.school || "", about: p.about || "" } });
      setP(r.profile);
      setSaved(r.profile);
      toast("Saved");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen>
      <Hdr title="About You" />
      <Note>Mentors you work with see this, so your first call starts in the right place. Every question is optional.</Note>
      {q.loading && !q.data ? <Loading /> : null}
      {q.error && !q.data ? <LoadError error={q.error} onRetry={q.reload} /> : null}
      {p ? (
        <>
          <Select label="When Are You Applying?" options={[NONE, ...YEARS.map((x) => x[1])]} value={label(YEARS, p.applyYear)} onChange={(l) => set({ applyYear: value(YEARS, l) })} />
          <Select label="Where Are You Now?" options={[NONE, ...STAGES.map((x) => x[1])]} value={label(STAGES, p.stage)} onChange={(l) => set({ stage: value(STAGES, l) })} />
          <Select label="MD, DO or Both?" options={[NONE, ...DEGREES.map((x) => x[1])]} value={label(DEGREES, p.degree)} onChange={(l) => set({ degree: value(DEGREES, l) })} />
          <Field label="College" value={p.school || ""} onChange={(v) => set({ school: v })} />
          <View style={{ gap: 6 }}>
            <FieldLabel>What Do You Want Help With?</FieldLabel>
            <Chips>
              {HELP.map(([v, l]) => <FChip key={v} label={l} on={p.helpWith.includes(v)} onPress={() => set({ helpWith: p.helpWith.includes(v) ? p.helpWith.filter((x) => x !== v) : [...p.helpWith, v] })} />)}
            </Chips>
          </View>
          <Field label="Anything Else Mentors Should Know? (300 Characters)" value={p.about || ""} onChange={(v) => set({ about: v.slice(0, 300) })} multiline />
          {error ? <Small style={{ color: c.danger }}>{error}</Small> : null}
          <Btn kind="dark" label={busy ? "Saving…" : "Save"} disabled={busy} onPress={save} />
        </>
      ) : null}
    </Screen>
  );
}
