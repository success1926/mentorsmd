"use client";

import { useEffect, useRef, useState } from "react";
import {
  ADMISSIONS_ROLE_TYPES,
  BEST_FOR,
  CLIENT_SCHOOLS_MAX,
  LANGUAGE_LEVELS,
  PROFILE_RULES as R,
  STRONGEST_STAGES,
  countWords,
} from "@/lib/options";
import { languagesOf, rolesOf, type AdmissionsRole, type Language } from "@/lib/profileCompleteness";
import { MedicalSchoolPicker } from "@/components/MedicalSchoolPicker";
import { SaveStatus } from "@/components/ui";
import { useConfirm } from "@/components/ConfirmDialog";
import { useUnsavedForm } from "@/lib/hooks/useUnsavedForm";

// Steps 2 to 10 of "My profile" (/dashboard/profile, mentor area v2, Oct
// 2026; docs/redesign-2026-10.md section 2): bio, admissions experience,
// clinical & research, who you're best for, credentials & highlights, known
// for, languages and a fun fact, then the optional schools your students
// got into. Each is a numbered step that folds open
// (ProfileStep). Every step has its own Save button, and each one saves the
// whole editor, so nothing typed elsewhere is lost. The page passes in which
// step is open and the checklist (lib/profileCompleteness.ts) for each
// step's done / not-done status.

export type EditorState = {
  bio: string;
  hasAdmissionsRoles: boolean | null;
  admissionsRoles: AdmissionsRole[];
  yearsAdvising: string;
  applicantsSupported: string;
  strongestStages: string[];
  specialtyInterest: string;
  researchSummary: string;
  bestFor: string[];
  bestForOther: string;
  highlights: string[];
  knownFor: string[];
  languages: Language[];
  funFact: string;
  clientSchools: string[];
};

const numText = (n: unknown) => (typeof n === "number" ? String(n) : "");

function initialState(p: any): EditorState {
  const highlights: string[] = Array.isArray(p.highlights) ? p.highlights : [];
  const knownFor: string[] = Array.isArray(p.knownFor) ? p.knownFor : [];
  return {
    bio: p.bio || "",
    hasAdmissionsRoles: typeof p.hasAdmissionsRoles === "boolean" ? p.hasAdmissionsRoles : null,
    admissionsRoles: rolesOf(p.admissionsRoles),
    yearsAdvising: numText(p.yearsAdvising),
    applicantsSupported: numText(p.applicantsSupported),
    strongestStages: p.strongestStages || [],
    specialtyInterest: p.specialtyInterest || "",
    researchSummary: p.researchSummary || "",
    bestFor: p.bestFor || [],
    bestForOther: p.bestForOther || "",
    // Always show at least the minimum number of rows to fill in.
    highlights: highlights.length >= R.highlightsMin ? highlights : [...highlights, ...Array(R.highlightsMin - highlights.length).fill("")],
    knownFor: Array.from({ length: R.knownForCount }, (_, i) => knownFor[i] || ""),
    languages: languagesOf(p.languages).length ? languagesOf(p.languages) : [{ name: "English", level: "NATIVE", canAdvise: true }],
    funFact: p.funFact || "",
    clientSchools: Array.isArray(p.clientSchools) ? p.clientSchools : [],
  };
}

const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

// What a save would send, to tell whether anything changed: empty rows and the order things were ticked in don't count.
function asText(s: EditorState) {
  const filled = (l: string[]) => l.map((x) => x.trim()).filter(Boolean);
  return JSON.stringify({ ...s, highlights: filled(s.highlights), clientSchools: filled(s.clientSchools), bestFor: [...s.bestFor].sort(), strongestStages: [...s.strongestStages].sort() });
}

function Counter({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return <span className="field-help" style={{ color: ok ? "var(--success-fg)" : undefined }}>{children}</span>;
}

export type StepStatus = { done: boolean; hint: string };

const NEW_ROLE: AdmissionsRole = { type: "INTERVIEWER", place: "", years: "", former: false };

// One numbered step that folds open and shut (one open at a time, opened
// from the link's #anchor). `status` comes from the checklist (what's
// saved), so it changes after Save. The chevron is the shared one
// (.toggle-btn), the same as every other section that opens and closes.
export function ProfileStep({ id, num, title, help, status, open, onToggle, children, onSave, saving, msg, nextLabel, doneLabel }: {
  id: string;
  num: number | null; // null = optional, not one of the numbered steps
  title: string;
  help?: string;
  status: StepStatus | undefined;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
  onSave?: () => void;
  saving?: boolean;
  msg?: { ok: boolean; text: string } | null;
  nextLabel?: string; // e.g. "4 Clinical & research"
  doneLabel?: string; // shown instead of "Done" (e.g. the hourly rate)
}) {
  const done = !!status?.done;
  return (
    <section id={id} className="profile-step" data-open={open} aria-labelledby={`${id}-title`}>
      <button type="button" className="profile-step-head toggle-btn" aria-expanded={open} aria-controls={`${id}-body`} onClick={onToggle}>
        <span className={`profile-step-num ${done ? "done" : ""}`} aria-hidden="true">{done ? "✓" : num ?? "+"}</span>
        <span className="grow stack-sm" style={{ gap: 0 }}>
          <b id={`${id}-title`}>
            <span className="sr-only">{num ? `Step ${num}: ` : "Optional: "}</span>
            {title}
          </b>
          {!open && <span className="small" style={{ color: done ? "var(--success-fg)" : "var(--muted)" }}>{done ? doneLabel || "Done" : status?.hint || "Not Done"}</span>}
        </span>
        {open && <span className={`badge ${done ? "badge-success" : "badge-warning"}`}>{done ? "Done" : "Not Done"}</span>}
      </button>
      {open && (
        <div id={`${id}-body`} className="profile-step-body">
          {help && <span className="text-secondary">{help}</span>}
          {children}
          {onSave && (
            <div className="row-wrap">
              <button type="button" className="btn btn-primary" disabled={saving} onClick={onSave}>{saving ? "Saving…" : nextLabel ? "Save and Continue" : "Save Changes"}</button>
              {nextLabel && <span className="text-muted small">Next: {nextLabel}</span>}
              {msg && <SaveStatus state={msg.ok ? "saved" : "error"} error={msg.text} />}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

// The editor's steps in order: [anchor id, checklist key, title].
export const EDITOR_STEPS: [string, string, string][] = [
  ["bio", "bio", "Bio"],
  ["admissions", "admissions", "Admissions Experience"],
  ["clinical", "clinical", "Clinical & Research"],
  ["best-for", "bestFor", "Who You're Best For"],
  ["highlights", "highlights", "Credentials & Highlights"],
  ["known-for", "knownFor", "Known For"],
  ["languages", "languages", "Languages"],
  ["fun-fact", "funFact", "Fun Fact"],
  // Optional (Nov 2026): not part of the checklist, so never "Not done".
  ["client-schools", "clientSchools", "Schools Your Students Got Into (Optional)"],
];

export function MentorProfileEditor({
  profile,
  onSaved,
  statusOf,
  openId,
  setOpenId,
  firstNum = 2,
  nextAfterLast,
  onDraftChange,
}: {
  profile: any;
  onSaved: () => void;
  statusOf: (key: string) => StepStatus | undefined;
  openId: string | null;
  setOpenId: (id: string | null) => void;
  firstNum?: number; // the number of the first step (Bio)
  nextAfterLast?: { id: string; label: string }; // the step after Fun fact
  onDraftChange?: (s: EditorState) => void; // for the live preview
}) {
  const [s, setS] = useState<EditorState>(() => initialState(profile));
  const [saving, setSaving] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ section: string; ok: boolean; text: string } | null>(null);
  // What was last saved; words typed since are kept, and leaving asks first.
  const [saved, setSaved] = useState<EditorState>(s);
  const { confirm, dialog } = useConfirm();
  useUnsavedForm(`profile-${profile.id}`, s, setS, asText(s) !== asText(saved), confirm);
  const set = (patch: Partial<EditorState>) => setS((prev) => ({ ...prev, ...patch }));
  useEffect(() => {
    onDraftChange?.(s);
  }, [s, onDraftChange]);

  // Choosing an undergrad stage in Basics makes the server tick "BS/MD" under
  // Who You're Best For. Tick it here too, or the next save would remove it.
  const seen = useRef(profile);
  useEffect(() => {
    const before = seen.current;
    seen.current = profile;
    if (before.mentorStage === profile.mentorStage) return;
    const added = ((profile.bestFor || []) as string[]).filter((v) => !(before.bestFor || []).includes(v));
    const add = (prev: EditorState) => ({ ...prev, bestFor: Array.from(new Set([...prev.bestFor, ...added])) });
    if (added.length) {
      setS(add);
      setSaved(add);
    }
  }, [profile]);

  const bioWords = countWords(s.bio);
  const researchWords = countWords(s.researchSummary);
  const highlightCount = s.highlights.filter((h) => h.trim()).length;
  const knownCount = s.knownFor.filter((h) => h.trim()).length;

  async function save(section: string) {
    // A role needs its years. Saving another step leaves unfinished roles
    // out, so they can't stop it (they stay on the page).
    const rolesOk = s.hasAdmissionsRoles === false || s.admissionsRoles.every((r) => r.years.trim());
    if (section === "admissions" && s.hasAdmissionsRoles && !rolesOk) {
      setMsg({ section, ok: false, text: "Add the years for each role, or remove the role." });
      return;
    }
    setSaving(section);
    setMsg(null);
    const res = await fetch("/api/profile", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        bio: s.bio,
        ...(rolesOk ? { hasAdmissionsRoles: s.hasAdmissionsRoles, admissionsRoles: s.hasAdmissionsRoles === false ? [] : s.admissionsRoles } : {}),
        yearsAdvising: s.yearsAdvising.trim() === "" ? null : Number(s.yearsAdvising),
        applicantsSupported: s.applicantsSupported.trim() === "" ? null : Number(s.applicantsSupported),
        strongestStages: s.strongestStages,
        specialtyInterest: s.specialtyInterest,
        researchSummary: s.researchSummary,
        bestFor: s.bestFor,
        bestForOther: s.bestForOther,
        highlights: s.highlights,
        knownFor: s.knownFor,
        languages: s.languages,
        funFact: s.funFact,
        clientSchools: s.clientSchools.map((x) => x.trim()).filter(Boolean),
      }),
    }).catch(() => Response.error());
    const d = await res.json().catch(() => ({}));
    setSaving(null);
    setMsg({ section, ok: res.ok, text: res.ok ? "Saved." : d.error || "Couldn't save" });
    if (!res.ok) return;
    // Roles still missing their years weren't sent.
    setSaved((was) => (rolesOk ? s : { ...s, hasAdmissionsRoles: was.hasAdmissionsRoles, admissionsRoles: was.admissionsRoles }));
    onSaved();
    // Save and continue: fold this step and open the next one.
    const i = EDITOR_STEPS.findIndex(([id]) => id === section);
    const next = EDITOR_STEPS[i + 1]?.[0] ?? nextAfterLast?.id ?? null;
    if (next) {
      setOpenId(next);
      setTimeout(() => document.getElementById(next)?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
    }
  }
  const sectionProps = (id: string) => {
    const i = EDITOR_STEPS.findIndex(([x]) => x === id);
    const [, key, title] = EDITOR_STEPS[i];
    const next = EDITOR_STEPS[i + 1];
    return {
      id,
      num: key === "clientSchools" ? null : firstNum + i,
      title,
      status:
        key === "clientSchools"
          ? { done: (profile.clientSchools || []).length > 0, hint: "Optional: shown as logos on your card and profile" }
          : statusOf(key),
      open: openId === id,
      onToggle: () => setOpenId(openId === id ? null : id),
      onSave: () => save(id),
      saving: saving !== null,
      msg: msg?.section === id ? msg : null,
      nextLabel: next ? (next[1] === "clientSchools" ? next[2] : `${firstNum + i + 1} ${next[2]}`) : nextAfterLast?.label,
    };
  };

  return (
    <>
      {dialog}
      <ProfileStep {...sectionProps("bio")} help="The paragraph students read first, next to your photo. 3 or 4 sentences: your path to medicine, what you help with most, and who you love working with.">
        <label className="field" style={{ marginBottom: 0 }}>
          <span className="field-label">Bio</span>
          <textarea
            className="input"
            style={{ minHeight: 150 }}
            maxLength={3000}
            value={s.bio}
            onChange={(e) => set({ bio: e.target.value })}
            placeholder="I'm an MS3 who sat on my school's admissions committee for two cycles. I love helping students who think their story isn't 'medical enough' find the thread that ties it together…"
          />
          <Counter ok={bioWords >= R.bioMinWords}>{bioWords} / {R.bioMinWords} words minimum</Counter>
        </label>
      </ProfileStep>

      <ProfileStep {...sectionProps("admissions")} help="Your experience on the admissions side, and the stages you help with most. Students trust specifics: say where and when.">
        <fieldset className="field" style={{ marginBottom: 0, border: 0, padding: 0 }}>
          <legend className="field-label" style={{ padding: 0, marginBottom: 8 }}>
            Have you served on a medical school admissions committee, or as an interviewer or application screener?
          </legend>
          <div className="seg" role="radiogroup" aria-label="Admissions roles: yes or no">
            {[
              { v: true, label: "Yes" },
              { v: false, label: "No" },
            ].map((o) => (
              <label key={o.label} className={`seg-opt${s.hasAdmissionsRoles === o.v ? " is-on" : ""}`} style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                <input
                  type="radio"
                  name="has-admissions-roles"
                  checked={s.hasAdmissionsRoles === o.v}
                  onChange={() => set({ hasAdmissionsRoles: o.v, ...(o.v && s.admissionsRoles.length === 0 ? { admissionsRoles: [{ ...NEW_ROLE }] } : {}) })}
                  style={{ accentColor: "var(--primary)", margin: 0 }}
                />
                {o.label}
              </label>
            ))}
          </div>
        </fieldset>
        {s.hasAdmissionsRoles === false && (
          <span className="alert alert-success small" role="status">Got it. Nothing about committee experience will appear on your profile.</span>
        )}
        {s.hasAdmissionsRoles === true && (
          <div className="stack-sm">
            <span className="field-label">Your Roles (at Least One)</span>
            {s.admissionsRoles.length === 0 && <span className="text-muted small">Add a committee, interviewer or screener role below.</span>}
            {s.admissionsRoles.map((r, i) => (
              <div key={i} className="row-wrap" style={{ alignItems: "flex-end", gap: 8, padding: 12, borderRadius: 12, background: "var(--tint-soft)" }}>
                <label className="field" style={{ marginBottom: 0, minWidth: 170 }}>
                  <span className="field-help">Role</span>
                  <select className="input" value={r.type} onChange={(e) => set({ admissionsRoles: s.admissionsRoles.map((x, j) => (j === i ? { ...x, type: e.target.value } : x)) })}>
                    {ADMISSIONS_ROLE_TYPES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </label>
                <label className="field grow" style={{ marginBottom: 0, minWidth: 160 }}>
                  <span className="field-help">Where (optional)</span>
                  <input className="input" maxLength={R.shortMax} value={r.place} placeholder="e.g. my medical school" onChange={(e) => set({ admissionsRoles: s.admissionsRoles.map((x, j) => (j === i ? { ...x, place: e.target.value } : x)) })} />
                </label>
                <label className="field" style={{ marginBottom: 0, width: 140 }}>
                  <span className="field-help">Years</span>
                  <input className={`input${msg?.section === "admissions" && !msg.ok && !r.years.trim() ? " input-error" : ""}`} aria-invalid={msg?.section === "admissions" && !msg.ok && !r.years.trim()} maxLength={40} value={r.years} placeholder="2023 to 2025" onChange={(e) => set({ admissionsRoles: s.admissionsRoles.map((x, j) => (j === i ? { ...x, years: e.target.value } : x)) })} />
                </label>
                <label className="check" style={{ paddingBottom: 10 }}>
                  <input type="checkbox" checked={r.former} onChange={(e) => set({ admissionsRoles: s.admissionsRoles.map((x, j) => (j === i ? { ...x, former: e.target.checked } : x)) })} />
                  Former
                </label>
                <button type="button" className="btn btn-ghost btn-sm" aria-label={`Remove role ${i + 1}`} onClick={() => set({ admissionsRoles: s.admissionsRoles.filter((_, j) => j !== i) })}>Remove</button>
              </div>
            ))}
            <button
              type="button"
              className="btn btn-soft btn-sm"
              style={{ alignSelf: "flex-start" }}
              disabled={s.admissionsRoles.length >= R.rolesMax}
              onClick={() => set({ admissionsRoles: [...s.admissionsRoles, { ...NEW_ROLE }] })}
            >
              + Add Another Role
            </button>
          </div>
        )}
        <div className="field" style={{ marginBottom: 0 }}>
          <span className="field-label">Strongest Stages (Pick at Least One)</span>
          <div className="seg" role="group" aria-label="Strongest stages">
            {STRONGEST_STAGES.map((o) => (
              <button type="button" key={o.value} className="seg-opt" aria-pressed={s.strongestStages.includes(o.value)} onClick={() => set({ strongestStages: toggle(s.strongestStages, o.value) })}>
                {o.label}
              </button>
            ))}
          </div>
        </div>
        <div className="grid-2">
          <label className="field" style={{ marginBottom: 0 }}>
            <span className="field-label">Years Advising Applicants (Optional)</span>
            <input className="input" type="number" min={0} max={60} step={1} value={s.yearsAdvising} onChange={(e) => set({ yearsAdvising: e.target.value })} placeholder="3" />
          </label>
          <label className="field" style={{ marginBottom: 0 }}>
            <span className="field-label">Applicants You&apos;ve Helped, About (Optional)</span>
            <input className="input" type="number" min={0} step={1} value={s.applicantsSupported} onChange={(e) => set({ applicantsSupported: e.target.value })} placeholder="40" />
          </label>
        </div>
        <span className="text-muted small">Left empty, these two don&apos;t show on your profile.</span>
      </ProfileStep>

      <ProfileStep {...sectionProps("clinical")} help="What you're drawn to clinically, and your research in 3 or 4 sentences: the questions, what you found, anything published or presented.">
        <label className="field" style={{ marginBottom: 0 }}>
          <span className="field-label">Specialty Interest</span>
          <input className="input" maxLength={R.shortMax} value={s.specialtyInterest} onChange={(e) => set({ specialtyInterest: e.target.value })} placeholder="e.g. Pediatric cardiology" />
        </label>
        <label className="field" style={{ marginBottom: 0 }}>
          <span className="field-label">Research Interests and Accomplishments</span>
          <textarea className="input" style={{ minHeight: 120 }} maxLength={R.textMax} value={s.researchSummary} onChange={(e) => set({ researchSummary: e.target.value })} />
          <Counter ok={researchWords >= R.researchMinWords}>{researchWords} / {R.researchMinWords} words minimum</Counter>
        </label>
      </ProfileStep>

      <ProfileStep {...sectionProps("best-for")} help="The students you help most. Students filter Browse mentors by these, so tick every one that's true (at least one).">
        <div className="grid-2" style={{ gap: 4 }}>
          {BEST_FOR.map((o) => (
            <label key={o.value} className="check">
              <input type="checkbox" checked={s.bestFor.includes(o.value)} onChange={() => set({ bestFor: toggle(s.bestFor, o.value) })} />
              {o.label}
            </label>
          ))}
        </div>
        <label className="field" style={{ marginBottom: 0, maxWidth: 420 }}>
          <span className="field-label">Other (Optional)</span>
          <input className="input" maxLength={60} value={s.bestForOther} onChange={(e) => set({ bestForOther: e.target.value })} placeholder="e.g. Military applicants" />
        </label>
      </ProfileStep>

      <ProfileStep {...sectionProps("highlights")} help={`${R.highlightsMin} to ${R.highlightsMax} short bullets: awards, leadership, publications, scores if you want to share them (MCAT or USMLE percentile is optional).`}>
        <div className="stack-sm">
          {s.highlights.map((h, i) => (
            <div key={i} className="row" style={{ gap: 8 }}>
              <span aria-hidden="true" className="text-muted">•</span>
              <input className="input grow" style={{ marginBottom: 0 }} aria-label={`Highlight ${i + 1}`} maxLength={R.shortMax} value={h} onChange={(e) => set({ highlights: s.highlights.map((x, j) => (j === i ? e.target.value : x)) })} />
              <button type="button" className="btn btn-ghost btn-sm" aria-label={`Remove highlight ${i + 1}`} onClick={() => set({ highlights: s.highlights.filter((_, j) => j !== i) })}>Remove</button>
            </div>
          ))}
          <div className="row-wrap">
            <button type="button" className="btn btn-soft btn-sm" disabled={s.highlights.length >= R.highlightsMax} onClick={() => set({ highlights: [...s.highlights, ""] })}>+ Add a Bullet</button>
            <Counter ok={highlightCount >= R.highlightsMin && highlightCount <= R.highlightsMax}>{highlightCount} of {R.highlightsMin} to {R.highlightsMax} bullets</Counter>
          </div>
        </div>
      </ProfileStep>

      <ProfileStep {...sectionProps("known-for")} help={`Exactly ${R.knownForCount} short bullets: what students say you're great at. Keep each one to a few words.`}>
        <div className="stack-sm">
          {s.knownFor.map((h, i) => (
            <div key={i} className="row" style={{ gap: 8 }}>
              <span aria-hidden="true" className="text-muted">{i + 1}.</span>
              <input className="input grow" style={{ marginBottom: 0 }} aria-label={`Known for ${i + 1}`} maxLength={R.knownForMax} value={h} placeholder={["Turning activity lists into stories", "Calm, honest interview feedback", "Fast, detailed essay edits"][i]} onChange={(e) => set({ knownFor: s.knownFor.map((x, j) => (j === i ? e.target.value : x)) })} />
            </div>
          ))}
          <Counter ok={knownCount === R.knownForCount}>{knownCount} of {R.knownForCount} bullets</Counter>
        </div>
      </ProfileStep>

      <ProfileStep {...sectionProps("languages")} help="Every language you speak, how well, and whether you can advise students in it. Languages you can advise in show on your profile.">
        <div className="stack-sm">
          {s.languages.map((l, i) => (
            <div key={i} className="row-wrap" style={{ gap: 8, alignItems: "flex-end" }}>
              <label className="field" style={{ marginBottom: 0, minWidth: 160 }}>
                <span className="field-help">Language</span>
                <input className="input" maxLength={40} value={l.name} onChange={(e) => set({ languages: s.languages.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} />
              </label>
              <label className="field" style={{ marginBottom: 0, minWidth: 150 }}>
                <span className="field-help">Level</span>
                <select className="input" value={l.level} onChange={(e) => set({ languages: s.languages.map((x, j) => (j === i ? { ...x, level: e.target.value } : x)) })}>
                  {LANGUAGE_LEVELS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </label>
              <label className="check" style={{ paddingBottom: 10 }}>
                <input type="checkbox" checked={l.canAdvise} onChange={(e) => set({ languages: s.languages.map((x, j) => (j === i ? { ...x, canAdvise: e.target.checked } : x)) })} />
                Can advise in it
              </label>
              <button type="button" className="btn btn-ghost btn-sm" aria-label={`Remove ${l.name || "language"}`} onClick={() => set({ languages: s.languages.filter((_, j) => j !== i) })}>Remove</button>
            </div>
          ))}
          <button type="button" className="btn btn-soft btn-sm" style={{ alignSelf: "flex-start" }} disabled={s.languages.length >= R.languagesMax} onClick={() => set({ languages: [...s.languages, { name: "", level: "FLUENT", canAdvise: true }] })}>
            + Add a Language
          </button>
        </div>
      </ProfileStep>

      <ProfileStep {...sectionProps("fun-fact")} help="One or two sentences that make you human: a hobby, a hidden talent, the strangest job you've had.">
        <label className="field" style={{ marginBottom: 0 }}>
          <span className="field-label">Fun Fact</span>
          <textarea className="input" style={{ minHeight: 80 }} maxLength={R.funFactMax} value={s.funFact} onChange={(e) => set({ funFact: e.target.value })} />
          <span className="field-help">{s.funFact.length} / {R.funFactMax} characters</span>
        </label>
      </ProfileStep>

      <ProfileStep
        {...sectionProps("client-schools")}
        help={`Medical schools (or programs) your students were accepted to, best first. They show as logos on your card and profile. Only list acceptances you personally helped with. Up to ${CLIENT_SCHOOLS_MAX}.`}
      >
        <div className="stack-sm">
          {s.clientSchools.map((name, i) => (
            <div key={i} className="row" style={{ gap: 8, alignItems: "flex-end" }}>
              <div className="grow">
                <MedicalSchoolPicker
                  label={`School ${i + 1}`}
                  help=""
                  value={name}
                  onChange={(v) => set({ clientSchools: s.clientSchools.map((x, j) => (j === i ? v : x)) })}
                />
              </div>
              <button type="button" className="btn btn-ghost btn-sm" style={{ marginBottom: 14 }} aria-label={`Remove ${name || "school"}`} onClick={() => set({ clientSchools: s.clientSchools.filter((_, j) => j !== i) })}>
                Remove
              </button>
            </div>
          ))}
          <button type="button" className="btn btn-soft btn-sm" style={{ alignSelf: "flex-start" }} disabled={s.clientSchools.length >= CLIENT_SCHOOLS_MAX} onClick={() => set({ clientSchools: [...s.clientSchools, ""] })}>
            + Add a School
          </button>
        </div>
      </ProfileStep>
    </>
  );
}
