"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { Avatar } from "@/components/Avatar";
import { useConfirm } from "@/components/ConfirmDialog";
import { LoadFailed } from "@/components/LoadFailed";
import { MedicalSchoolPicker } from "@/components/MedicalSchoolPicker";
import { EDITOR_STEPS, MentorProfileEditor, ProfileStep, type EditorState } from "@/components/MentorProfileEditor";
import { PreviewProfileButton, notifyProfileChanged, useMentorStatus } from "@/components/MentorShell";
import { LoadingBlock, PageHeader } from "@/components/ui";
import { OfferGuideButton } from "@/components/OfferGuide";
import { ProfilePhoto } from "@/components/ProfilePhoto";
import { ADMISSIONS_ROLE_TYPES, SCHOOL_TYPES, STAGES, UNDERGRAD_SCHOOL_MAX, isUndergrad, labelFor, mentorSchoolName, mentorStageTag, money, ownSchoolLabel, schoolTypeOptional, usesOwnSchool } from "@/lib/options";
import { previewHref } from "@/lib/mentorNav";
import { useUnsavedForm } from "@/lib/hooks/useUnsavedForm";
import type { ProfileSection } from "@/lib/profileCompleteness";

// My profile (mentor area v2, Oct 2026): what's behind "Finish your
// profile" (lib/profileCompleteness.ts): nine numbered steps that fold open
// one at a time, one optional step, and a link to set the hourly rate
// (edited in Rates & packages), with a progress bar. On the right: "How students see you"
// (a preview card that updates as you type) and whether the profile is
// hidden from Browse or live. This used to be on /account (old links like
// /account#bio come here).

const LIMITS = { credential: 200 };

// Anchors in order (step 1 basics, 2-10 the editor, then the rate link).
const STEP_IDS = ["basics", ...EDITOR_STEPS.map(([id]) => id), "rate"];
const KEY_OF: Record<string, string> = { basics: "basics", rate: "rate", ...Object.fromEntries(EDITOR_STEPS.map(([id, key]) => [id, key])) };

type Basics = { credential: string; medicalSchool: string; undergradSchool: string; mentorStage: string; schoolType: string };

export default function MyProfilePage() {
  const { data: session } = useSession();
  const role = (session?.user as any)?.role;
  const [profile, setProfile] = useState<any>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [draft, setDraft] = useState<EditorState | null>(null);
  const [basics, setBasics] = useState<Basics | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const opened = useRef(false);
  const status = useMentorStatus();

  const loadProfile = useCallback(() => {
    setFailed(false);
    return fetch("/api/profile")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => {
        const p = d.profile;
        if (!p) return setFailed(true);
        setProfile(p);
        setPhotoUrl(p.photoUrl);
        setBasics((b) => b ?? { credential: p.credential || "", medicalSchool: p.medicalSchool || "", undergradSchool: p.undergradSchool || "", mentorStage: p.mentorStage || "", schoolType: p.schoolType || "" });
        // First load: open the step from the link (#bio), or the first one
        // still to do.
        if (!opened.current) {
          opened.current = true;
          const hash = window.location.hash.slice(1);
          const firstTodo = (p.progress?.sections || []).find((s: ProfileSection) => !s.done)?.key;
          setOpenId(STEP_IDS.includes(hash) ? hash : STEP_IDS.find((id) => KEY_OF[id] === firstTodo) ?? null);
        }
      })
      .catch(() => setFailed(true));
  }, []);

  useEffect(() => {
    if (role === "SELLER") loadProfile();
  }, [role, loadProfile]);

  // Scroll to the step from the link once it's on the page.
  useEffect(() => {
    const hash = window.location.hash.slice(1);
    if (profile && STEP_IDS.includes(hash)) document.getElementById(hash)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [!!profile]); // eslint-disable-line react-hooks/exhaustive-deps

  const onSaved = useCallback(() => {
    loadProfile();
    notifyProfileChanged();
  }, [loadProfile]);

  if (session && role !== "SELLER") return <div className="page-mid"><div className="alert">This page is for mentor accounts. <Link href="/account" className="link">Your Account</Link></div></div>;
  if (failed && !profile) return <div className="page-mid"><LoadFailed text="Couldn't load your profile." onRetry={loadProfile} /></div>;
  if (!profile || !basics) return <div className="page-mid"><LoadingBlock lines={3} cards={4} /></div>;

  const progress = profile.progress as { sections: ProfileSection[]; done: number; total: number; complete: boolean };
  const statusOf = (key: string) => progress.sections.find((s) => s.key === key);
  const pct = Math.round((progress.done / progress.total) * 100);
  const toggle = (id: string) => setOpenId(openId === id ? null : id);
  const rateCents: number | null = profile.hourlyRateCents ?? null;
  const left = progress.sections.filter((s) => !s.done);

  return (
    <div className="page stack-lg" style={{ gap: 24 }}>
      <PageHeader
        title="My Profile"
        lede="Nine short steps and your hourly rate, plus one optional step. Each step saves on its own."
        actions={<PreviewProfileButton mentorId={profile.id} />}
      />

      <div className="setup-band">
        <div className="between">
          <b className="setup-band-n">{progress.done} of {progress.total} steps done</b>
          <span>{pct}%</span>
        </div>
        <div className="progress-track" role="progressbar" aria-label="Profile steps done" aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.done}>
          <div style={{ width: `${pct}%` }} />
        </div>
        <nav className="setup-rail" aria-label="Profile steps">
          {STEP_IDS.map((id, i) => {
            const s = statusOf(KEY_OF[id]);
            if (!s) return null;
            return (
              <a
                key={id}
                href={`#${id}`}
                className={s.done ? "is-done" : ""}
                aria-current={openId === id ? "step" : undefined}
                onClick={(e) => {
                  e.preventDefault();
                  if (id !== "rate") setOpenId(id);
                  window.setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
                }}
              >
                <span aria-hidden="true">{s.done ? "✓" : id === "rate" ? 10 : i + 1}</span>
                {s.label}
              </a>
            );
          })}
          {/* Steps done on another page (hours and packages). */}
          {progress.sections.filter((x) => !Object.values(KEY_OF).includes(x.key)).map((x) => (
            <Link key={x.key} href={x.href || "/dashboard/packages"} className={x.done ? "is-done" : ""}>
              <span aria-hidden="true">{x.done ? "✓" : 11}</span>
              {x.label}
            </Link>
          ))}
        </nav>
      </div>

      <div className="profile-steps-grid">
        <div className="stack" style={{ gap: 12, minWidth: 0 }}>
          <BasicsStep
            profile={profile}
            basics={basics}
            setBasics={setBasics}
            photoUrl={photoUrl}
            setPhotoUrl={(u) => {
              setPhotoUrl(u);
              onSaved();
            }}
            status={statusOf("basics")}
            open={openId === "basics"}
            onToggle={() => toggle("basics")}
            onDone={() => setOpenId("bio")}
            onSaved={onSaved}
          />
          <MentorProfileEditor
            key={profile.id}
            profile={profile}
            onSaved={onSaved}
            statusOf={statusOf}
            openId={openId}
            setOpenId={setOpenId}
            firstNum={2}
            onDraftChange={setDraft}
          />
          {/* The rate is set in Rates & packages; here it's a link. */}
          <section id="rate" className="card stack-sm profile-rate-card">
            <div className="between" style={{ gap: 12, flexWrap: "wrap" }}>
              <b>Hourly Rate</b>
              <span className={`badge ${statusOf("rate")?.done ? "badge-success" : "badge-warning"}`}>{rateCents ? `${money(rateCents)}/hr` : "Not Set"}</span>
            </div>
            <span className="text-secondary">
              {rateCents ? <>Your rate is <b>{money(rateCents)}/hr</b>. Every price on your profile is hours × rate.</> : "Set one hourly rate (at least $50). Every price on your profile is hours × rate."}
            </span>
            <div className="row-wrap">
              <Link href="/dashboard/packages#rate" className={`btn btn-sm ${rateCents ? "" : "btn-primary"}`}>
                {rateCents ? "Edit in Rates & Packages" : "Set Your Rate"}
              </Link>
              <OfferGuideButton rateCents={rateCents} tab="hourly" className="btn-link small">How Hourly Work, Bundles and Packages Fit Together</OfferGuideButton>
            </div>
          </section>
        </div>

        <aside className="profile-side">
          <b>How Students See You</b>
          <PreviewCard profile={profile} basics={basics} photoUrl={photoUrl} draft={draft} rateCents={rateCents} />
          <span className="text-muted small">Updates as you edit. The roles line only shows if you answered Yes.</span>
          <div className="card stack-sm" style={{ padding: 16 }}>
            {!progress.complete && status?.mentor?.listed ? (
              <>
                <span className="row" style={{ gap: 8 }}><span className="mentor-status-dot warn" aria-hidden="true" /><b>Live on Browse</b></span>
                <span className="text-secondary small">
                  Still to do: {left.map((s) => s.label).join(", ")}. You stay on Browse while you finish.
                </span>
              </>
            ) : !progress.complete ? (
              <>
                <span className="row" style={{ gap: 8 }}><span className="mentor-status-dot warn" aria-hidden="true" /><b>Hidden Until All Required Steps Are Done</b></span>
                <span className="text-secondary small">
                  {left.length} step{left.length === 1 ? "" : "s"} left: {left.map((s) => s.label).join(", ")}.
                </span>
              </>
            ) : status?.mentor && !status.mentor.listed ? (
              <>
                <span className="row" style={{ gap: 8 }}><span className="mentor-status-dot warn" aria-hidden="true" /><b>Complete, but Hidden from Browse</b></span>
                <span className="text-secondary small">
                  {status.mentor.removed || status.mentor.safetyHold || status.mentor.paused ? (
                    <>
                      {status.mentor.removed ? "Your profile is removed. Restore it in " : status.mentor.safetyHold ? "Paused by MentorsMD for a safety review. Questions? See " : "Your profile is paused. Switch it back on in "}
                      <Link href="/dashboard/settings" className="link">Settings</Link>.
                    </>
                  ) : (
                    "Save any step above and you'll be listed."
                  )}
                </span>
              </>
            ) : (
              <>
                <span className="row" style={{ gap: 8 }}><span className="mentor-status-dot" aria-hidden="true" /><b>Live on Browse</b></span>
                <span className="text-secondary small">
                  {status?.mentor && !status.mentor.payoutsStarted ? (
                    <>Students can find you. <Link href="/dashboard/payouts" className="link">Set Up Payouts</Link> so they can buy.</>
                  ) : (
                    "Students can find you and buy from you."
                  )}
                </span>
              </>
            )}
            <Link href={previewHref(profile.id)} className="btn btn-sm" style={{ alignSelf: "flex-start", marginTop: 4 }}>Preview My Profile</Link>
          </div>
        </aside>
      </div>
    </div>
  );
}

// Step 1: photo, one-line credential, medical school, stage, school type.
function BasicsStep({ profile, basics, setBasics, photoUrl, setPhotoUrl, status, open, onToggle, onDone, onSaved }: {
  profile: any;
  basics: Basics;
  setBasics: (b: Basics) => void;
  photoUrl: string | null;
  setPhotoUrl: (u: string | null) => void;
  status: ProfileSection | undefined;
  open: boolean;
  onToggle: () => void;
  onDone: () => void;
  onSaved: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const set = (patch: Partial<Basics>) => setBasics({ ...basics, ...patch });
  const [saved, setSaved] = useState(() => JSON.stringify(basics));
  const { confirm, dialog } = useConfirm();
  useUnsavedForm(`profile-basics-${profile.id}`, basics, setBasics, JSON.stringify(basics) !== saved, confirm);
  const stage = basics.mentorStage;
  const undergrad = isUndergrad(stage);
  const gapYear = stage === "GAP_YEAR";
  const ownSchool = usesOwnSchool(stage);
  const typeOptional = schoolTypeOptional(stage);

  async function save() {
    setSaving(true);
    setMsg(null);
    // Only what's filled in, plus anything that was saved before and is empty
    // now (the server says if it can't be empty).
    const body: Record<string, string | null> = {};
    if (basics.credential.trim() || profile.credential) body.credential = basics.credential;
    if (usesOwnSchool(basics.mentorStage)) {
      // Their own school required, medical school optional (can be cleared).
      body.undergradSchool = basics.undergradSchool;
      body.medicalSchool = basics.medicalSchool;
    } else if (basics.medicalSchool.trim() || profile.medicalSchool) body.medicalSchool = basics.medicalSchool;
    if (basics.mentorStage) body.mentorStage = basics.mentorStage;
    if (basics.schoolType) body.schoolType = basics.schoolType;
    else if (typeOptional) body.schoolType = null;
    const res = await fetch("/api/profile", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => Response.error());
    const d = await res.json().catch(() => ({}));
    setSaving(false);
    setMsg(res.ok ? { ok: true, text: "Saved." } : { ok: false, text: d.error || "Couldn't save" });
    if (!res.ok) return;
    setSaved(JSON.stringify(basics));
    onSaved();
    onDone();
    setTimeout(() => document.getElementById("bio")?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  }

  return (
    <ProfileStep
      id="basics"
      num={1}
      title="Photo & Basics"
      help="Your photo, a one-line credential, and your school, stage and school type. Shown on your profile and used by the Browse mentors filters."
      status={status}
      open={open}
      onToggle={onToggle}
      onSave={save}
      saving={saving}
      msg={msg}
      nextLabel="2 Bio"
    >
      {dialog}
      <ProfilePhoto name={profile.name} photoUrl={photoUrl} onChanged={setPhotoUrl} />
      <label className="field" style={{ marginBottom: 0 }}>
        <span className="field-label">One-Line Credential</span>
        <input className="input" placeholder={undergrad ? "e.g. BS/MD junior at [school]" : gapYear ? "e.g. Gap year, starting at [school] in 2027" : stage === "OTHER" ? "e.g. PhD candidate at [school]" : "e.g. MS3 at [school] · Admissions interviewer"} value={basics.credential} maxLength={LIMITS.credential} onChange={(e) => set({ credential: e.target.value })} />
      </label>
      <div className="field" style={{ marginBottom: 0 }}>
        <span className="field-label">Your Stage</span>
        <div className="seg" style={{ flexWrap: "wrap" }}>
          {STAGES.map((o) => (
            <button type="button" key={o.value} className="seg-opt" aria-pressed={basics.mentorStage === o.value} onClick={() => set({ mentorStage: o.value })}>{o.label}</button>
          ))}
        </div>
        {undergrad && <span className="field-help">For undergrads in a BS/MD program. &quot;BS/MD&quot; is ticked under Who you&apos;re best for when you save; you can untick it.</span>}
        {gapYear && <span className="field-help">Between college and medical school.</span>}
        {stage === "OTHER" && <span className="field-help">Your one-line credential above tells students what you do, so write it clearly. &quot;Other&quot; isn&apos;t shown as a tag.</span>}
      </div>
      {ownSchool ? (
        <>
          <label className="field" style={{ marginBottom: 0 }}>
            <span className="field-label">{ownSchoolLabel(stage)}</span>
            <input className="input" placeholder={stage === "OTHER" ? "e.g. Johns Hopkins University" : "e.g. Brown University"} value={basics.undergradSchool} maxLength={UNDERGRAD_SCHOOL_MAX} onChange={(e) => set({ undergradSchool: e.target.value })} required />
            <span className="field-help">Shown on your profile in place of a medical school.</span>
          </label>
          <MedicalSchoolPicker
            value={basics.medicalSchool}
            onChange={(v) => set({ medicalSchool: v })}
            label={undergrad ? "Medical School Your BS/MD Program Leads to (Optional)" : gapYear ? "Medical School You're Starting (Optional)" : "Medical School (Optional)"}
            help={gapYear ? "If you've been accepted. Leave blank if not, or if you'd rather not say." : "Leave blank if you'd rather not say."}
          />
        </>
      ) : (
        <MedicalSchoolPicker value={basics.medicalSchool} onChange={(v) => set({ medicalSchool: v })} required help="Start typing and pick your school; not listed? Type its full name." />
      )}
      <div className="field" style={{ marginBottom: 0 }}>
        <span className="field-label">{undergrad ? "Your BS/MD Program Leads To" : gapYear ? "Heading to (Optional)" : typeOptional ? "School Type (Optional)" : "School Type"}</span>
        <div className="seg">
          {SCHOOL_TYPES.map((o) => (
            <button type="button" key={o.value} className="seg-opt" aria-pressed={basics.schoolType === o.value} onClick={() => set({ schoolType: typeOptional && basics.schoolType === o.value ? "" : o.value })}>{o.label}</button>
          ))}
        </div>
        {typeOptional && <span className="field-help">Shown as a tag on your profile. Click it again to clear.</span>}
      </div>
    </ProfileStep>
  );
}

// "How students see you": a small version of the Browse card, from what's
// typed (not yet saved) so it updates as the mentor edits.
function PreviewCard({ profile, basics, photoUrl, draft, rateCents }: { profile: any; basics: Basics; photoUrl: string | null; draft: EditorState | null; rateCents: number | null }) {
  const bio = (draft?.bio ?? profile.bio ?? "").trim();
  const yes = (draft ? draft.hasAdmissionsRoles : profile.hasAdmissionsRoles) === true;
  const roles: any[] = yes ? (draft?.admissionsRoles ?? profile.admissionsRoles ?? []) : [];
  const roleChips = Array.from(
    new Set<string>(roles.map((r) => (r.former ? `Former ${labelFor(ADMISSIONS_ROLE_TYPES, r.type).toLowerCase()}` : labelFor(ADMISSIONS_ROLE_TYPES, r.type))))
  );
  const line = [mentorSchoolName(basics), mentorStageTag(basics.mentorStage)].filter(Boolean).join(" · ");
  return (
    <div className="card stack-sm" style={{ padding: 16, boxShadow: "var(--shadow-sm)" }}>
      <div className="row" style={{ gap: 12, alignItems: "flex-start" }}>
        <Avatar name={profile.name || "?"} photoUrl={photoUrl} style={{ width: 56, height: 56, fontSize: 20 }} />
        <div className="stack-sm" style={{ gap: 2, minWidth: 0 }}>
          <b style={{ fontSize: 16 }}>{profile.name}</b>
          <span className="small">{basics.credential || <span className="text-muted">Your one-line credential</span>}</span>
          {line && <span className="text-muted small">{line}</span>}
        </div>
      </div>
      <p className="text-secondary small" style={{ display: "-webkit-box", WebkitLineClamp: 3, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
        {bio || "The first lines of your bio show here."}
      </p>
      {(roleChips.length > 0 || basics.schoolType) && (
        <div className="row-wrap" style={{ gap: 6 }}>
          {roleChips.map((c) => <span key={c} className="badge badge-brand">{c}</span>)}
          {basics.schoolType && <span className="badge">{labelFor(SCHOOL_TYPES, basics.schoolType)}</span>}
        </div>
      )}
      <div className="between" style={{ borderTop: "1px solid var(--line)", paddingTop: 10, marginTop: 4 }}>
        <b>{rateCents ? `${money(rateCents)}/hr` : <span className="text-muted">No rate yet</span>}</b>
        <Link href={previewHref(profile.id)} className="link small">View Profile</Link>
      </div>
    </div>
  );
}
