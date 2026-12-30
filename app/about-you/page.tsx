"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { ProfilePhoto } from "@/components/ProfilePhoto";
import { notifyPackagesChanged } from "@/components/NavStatus";
import { ABOUT_MAX, APPLY_YEARS, HELP_OPTIONS, SCHOOL_MAX, STUDENT_DEGREES, STUDENT_STAGES, type StudentProfile } from "@/lib/studentProfile";
import type { Option } from "@/lib/options";
import { postJson } from "@/lib/postJson";
import { sitePath } from "@/lib/sessionRules";
import { useConfirm } from "@/components/ConfirmDialog";
import { useUnsavedForm } from "@/lib/hooks/useUnsavedForm";
import { Alert, Field, PageHeader } from "@/components/ui";

// "About you" (Oct 2026): the student's optional profile for mentors
// (lib/studentProfile.ts). Everything is optional; only mentors they've
// messaged, booked or bought from can see it. With ?welcome=1 it's the
// skippable step right after signup.
export default function AboutYouPage() {
  return (
    <Suspense fallback={<div className="page-mid text-muted">Loading…</div>}>
      <AboutYou />
    </Suspense>
  );
}

const EMPTY: StudentProfile = { applyYear: null, stage: null, degree: null, school: null, helpWith: [], about: null };

// What a save would send, to tell whether anything changed.
const asText = (p: StudentProfile) => JSON.stringify({ ...p, school: p.school || null, about: p.about || null, helpWith: [...p.helpWith].sort() });

function Choice({ options, value, onChange, label }: { options: Option[]; value: string | null; onChange: (v: string | null) => void; label: string }) {
  return (
    <div className="row-wrap" role="group" aria-label={label} style={{ gap: 8 }}>
      {options.map((o) => (
        <button key={o.value} type="button" className="seg-opt" aria-pressed={value === o.value} onClick={() => onChange(value === o.value ? null : o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

function AboutYou() {
  const router = useRouter();
  const search = useSearchParams();
  const welcome = search?.get("welcome") === "1";
  // After signing up from a mentor's profile, go back there (same-site paths only).
  const after = sitePath(search?.get("next"), "/mentors");
  const { data: session, status } = useSession();
  const isStudent = (session?.user as any)?.role === "BUYER";
  const [p, setP] = useState<StudentProfile | null>(null);
  const [me, setMe] = useState<{ name: string; photoUrl: string | null; minor: boolean } | null>(null);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [saved, setSaved] = useState("");
  const { confirm, dialog } = useConfirm();
  // The key changes once the saved answers are here, so kept changes go on top of them.
  const forget = useUnsavedForm(p ? "about-you" : "about-you-loading", p, setP, !!p && asText(p) !== saved, confirm);
  const set = (patch: Partial<StudentProfile>) => {
    setP((prev) => ({ ...(prev || EMPTY), ...patch }));
    setMsg(null);
  };

  // Never shows an empty form when the saved answers couldn't be loaded:
  // saving that would wipe them.
  const load = useCallback(() => {
    if (!isStudent) return;
    setFailed(false);
    fetch("/api/me/student-profile")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("Not loaded"))))
      .then((d) => {
        // Already saved or skipped once: the after-signup step isn't shown again.
        if (welcome && d.savedAt) return router.replace(after);
        setSaved(asText(d.profile || EMPTY));
        setP(d.profile || EMPTY);
        setMe({ name: d.name || "", photoUrl: d.photoUrl || null, minor: !!d.minor });
      })
      .catch(() => setFailed(true));
  }, [isStudent, welcome, router, after]);
  useEffect(load, [load]);

  if (status === "loading") return <div className="page-mid text-muted">Loading…</div>;
  if (!isStudent) {
    return (
      <div className="page-narrow">
        <div className="alert">This page is for student accounts. <Link href="/" className="link">Go Home</Link></div>
      </div>
    );
  }
  if (failed && (!p || !me)) {
    return (
      <div className="page-mid stack">
        <Alert tone="danger">Couldn&apos;t load your answers. Check your connection and try again.</Alert>
        <div className="row-wrap">
          <button type="button" className="btn btn-primary" onClick={load}>Try Again</button>
          {welcome && <Link href={after} className="btn btn-ghost">Skip for Now</Link>}
        </div>
      </div>
    );
  }
  if (!p || !me) return <div className="page-mid text-muted">Loading…</div>;

  async function save() {
    if (!p) return;
    setSaving(true);
    setMsg(null);
    const { ok, data: d } = await postJson("/api/me/student-profile", p, "PATCH");
    setSaving(false);
    if (!ok) return setMsg({ ok: false, text: d.error || "Couldn't save. Please try again." });
    setSaved(asText(p));
    notifyPackagesChanged(); // the sidebar's "Add" reminder
    if (welcome) return router.push(after);
    setMsg({ ok: true, text: "Saved. Your mentors see this next to your messages and before calls." });
  }

  async function skip() {
    forget();
    await fetch("/api/me/student-profile", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ skip: true }) }).catch(() => {});
    router.push(after);
  }

  const aboutLeft = ABOUT_MAX - (p.about || "").length;

  return (
    <div className="page-mid stack-lg about-you-page">
      {dialog}
      <PageHeader
        title={welcome ? "Tell Mentors a Bit About You" : "About You"}
        lede={
          <>
            {welcome ? "It takes a minute, and every question is optional. " : ""}
            Mentors you message, book or buy from see this, so they know where you are before your first call. It&apos;s never shown publicly.
          </>
        }
      />

      <section className="card stack about-you-card">
        {me.minor ? (
          <span className="text-secondary small">Students under 18 don&apos;t add a profile photo. Mentors see your initials.</span>
        ) : (
          <ProfilePhoto
            name={me.name}
            photoUrl={me.photoUrl}
            onChanged={(url) => setMe({ ...me, photoUrl: url })}
            hint="Optional. Only your mentors see it. You can position and zoom it before it's saved."
          />
        )}

        <div className="stack-sm">
          <b>When Are You Applying?</b>
          <Choice options={APPLY_YEARS} value={p.applyYear} onChange={(v) => set({ applyYear: v })} label="When You're Applying" />
        </div>

        <div className="stack-sm">
          <b>Where Are You in the Process?</b>
          <Choice options={STUDENT_STAGES} value={p.stage} onChange={(v) => set({ stage: v })} label="Your Stage" />
        </div>

        <div className="stack-sm">
          <b>Applying To</b>
          <Choice options={STUDENT_DEGREES} value={p.degree} onChange={(v) => set({ degree: v })} label="MD, DO or Both" />
        </div>

        <Field id="ay-school" label="Undergrad School or State" optional>
          <input className="input" maxLength={SCHOOL_MAX} value={p.school || ""} onChange={(e) => set({ school: e.target.value })} placeholder="e.g. UCLA, or Ohio" />
        </Field>

        <div className="stack-sm">
          <b>What Do You Want Help With?</b>
          <span className="text-muted small">Pick any.</span>
          <div className="row-wrap" role="group" aria-label="What you want help with" style={{ gap: 8 }}>
            {HELP_OPTIONS.map((o) => {
              const on = p.helpWith.includes(o.value);
              return (
                <button key={o.value} type="button" className="seg-opt" aria-pressed={on} onClick={() => set({ helpWith: on ? p.helpWith.filter((h) => h !== o.value) : [...p.helpWith, o.value] })}>
                  {o.label}
                </button>
              );
            })}
          </div>
        </div>

        <Field id="ay-about" label="A Few Lines About You and Your Goals" optional help={`${aboutLeft} characters left`}>
          <textarea
            className="input"
            rows={3}
            maxLength={ABOUT_MAX}
            value={p.about || ""}
            onChange={(e) => set({ about: e.target.value })}
            placeholder="e.g. Biology major, first-gen, hoping for primary care. My personal statement draft needs a stronger story."
          />
        </Field>

        {msg && <Alert tone={msg.ok ? "success" : "danger"}>{msg.text}</Alert>}
        <div className="row-wrap">
          <button type="button" className="btn btn-primary" disabled={saving} onClick={save}>{saving ? "Saving…" : welcome ? (search?.get("next") ? "Save and Continue" : "Save and Find a Mentor") : "Save"}</button>
          {welcome && <button type="button" className="btn btn-ghost" onClick={skip}>Skip for Now</button>}
        </div>
      </section>
    </div>
  );
}
