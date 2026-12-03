"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { uploadFile } from "@/lib/upload";
import {
  APPLICATION_LIMITS as L,
  BLURB_MAX_WORDS,
  BLURB_MIN_WORDS,
  HONEYPOT_FIELD,
  APPLICATION_STAGES,
  RESUME_MAX_BYTES,
  type ApplicationStage,
  countWords,
  resumeExtension,
} from "@/lib/applicationRules";
import { Honeypot, useRecaptcha, RecaptchaNotice } from "@/components/FormGuards";
import { MedicalSchoolPicker } from "@/components/MedicalSchoolPicker";
import { Alert, Field } from "@/components/ui";
import { clearDraft, useFormDraft } from "@/lib/formDraft";
import { firstName } from "@/lib/format";

// The public "Apply to mentor" form. The resume goes straight to private
// storage first (upload link from /api/applications/resume, lib/upload.ts),
// then the form is sent to /api/applications with the file's path.
export function MentorApplicationForm() {
  const [form, setForm] = useState({ name: "", email: "", phone: "", medicalSchool: "", undergradSchool: "", residency: "", blurb: "" });
  const [stage, setStage] = useState<ApplicationStage>("MEDICAL");
  // The resume has to be picked again: browsers don't keep files.
  useFormDraft("apply", { form, stage }, (v) => { setForm((f) => ({ ...f, ...v.form })); setStage(v.stage); }, (v) => Object.values(v.form).every((x) => !x));
  // Undergrads (BS/MD), gap years and others give their own school.
  const undergrad = stage !== "MEDICAL";
  const [honeypot, setHoneypot] = useState("");
  const [resume, setResume] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [status, setStatus] = useState<"idle" | "uploading" | "sending" | "done">("idle");
  const fileRef = useRef<HTMLInputElement>(null);
  const doneRef = useRef<HTMLDivElement>(null);
  const recaptcha = useRecaptcha();

  // Old /become-a-mentor/apply links redirect to #apply; the browser's own
  // jump happens before the page settles, so scroll there once it has.
  useEffect(() => {
    if (window.location.hash !== "#apply") return;
    const t = setTimeout(() => document.getElementById("apply")?.scrollIntoView(), 150);
    return () => clearTimeout(t);
  }, []);

  const words = countWords(form.blurb);
  const blurbOk = words >= BLURB_MIN_WORDS && words <= BLURB_MAX_WORDS;
  const ready = form.name.trim() && form.email.trim() && form.phone.trim() && (undergrad ? form.undergradSchool : form.medicalSchool).trim() && blurbOk && resume;
  const busy = status === "uploading" || status === "sending";

  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm({ ...form, [key]: e.target.value });

  function pickResume(file: File | null) {
    setError("");
    if (!file) return setResume(null);
    if (!resumeExtension(file.name)) {
      if (fileRef.current) fileRef.current.value = "";
      return setError("Your resume must be a PDF or Word file (.pdf, .doc or .docx).");
    }
    if (file.size === 0) {
      if (fileRef.current) fileRef.current.value = "";
      return setError("That file is empty. Please pick another.");
    }
    if (file.size > RESUME_MAX_BYTES) {
      if (fileRef.current) fileRef.current.value = "";
      return setError("Your resume must be 5MB or smaller.");
    }
    setResume(file);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!ready || busy || !resume) return;
    setError("");
    setStatus("uploading");
    try {
      const uploaded = await uploadFile("/api/applications/resume", resume, { [HONEYPOT_FIELD]: honeypot });
      setStatus("sending");
      const res = await fetch("/api/applications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          stage,
          resumeUrl: uploaded.path,
          resumeName: resume.name.slice(0, 150),
          [HONEYPOT_FIELD]: honeypot,
          recaptchaToken: await recaptcha("mentor_application"),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Something went wrong. Please try again.");
      clearDraft("apply");
      setStatus("done");
    } catch (err: any) {
      setStatus("idle");
      const msg = err?.message || "";
      setError(
        /upload|too large|type isn't/i.test(msg) && !/PDF|Word|5MB|today|tomorrow/i.test(msg)
          ? "We couldn't upload your resume. Check it's a PDF or Word file under 5MB and try again."
          : msg || "Something went wrong. Please try again."
      );
    }
  }

  // The form sits partway down /become-a-mentor, so bring the thank-you
  // into view rather than jumping to the top of the page.
  useEffect(() => {
    if (status === "done") doneRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [status]);

  if (status === "done") {
    return (
      <div ref={doneRef} className="card stack" style={{ gap: 14, scrollMarginTop: 150 }}>
        <h2 className="block-title">Thank you, {firstName(form.name)}!</h2>
        <p className="text-secondary">
          Your application is in. We&apos;ve sent a confirmation to <b>{form.email.trim()}</b>. Our senior team reviews every application and usually replies within a few days. If you&apos;re a fit, you&apos;ll get a one-time invite link to set up your mentor profile.
        </p>
        <div className="row-wrap">
          <Link href="/" className="btn btn-primary">Back to MentorsMD</Link>
          <Link href="/mentors" className="btn">See Our Mentors</Link>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="card stack" style={{ gap: 0 }} noValidate>
      <div className="field">
        <span className="field-label">Where Are You Now?</span>
        <div className="seg" style={{ flexWrap: "wrap" }}>
          {APPLICATION_STAGES.map((s) => (
            <button type="button" key={s.value} className="seg-opt" aria-pressed={stage === s.value} onClick={() => setStage(s.value)}>{s.label}</button>
          ))}
        </div>
      </div>
      <div className="grid-2" style={{ gap: "0 20px" }}>
        <Field id="apply-name" label="Full Name">
          <input className="input" autoComplete="name" maxLength={L.name} value={form.name} onChange={set("name")} required />
        </Field>
        <Field id="apply-email" label="Email">
          <input className="input" type="email" autoComplete="email" maxLength={L.email} value={form.email} onChange={set("email")} required />
        </Field>
        <Field id="apply-phone" label="Phone">
          <input className="input" type="tel" autoComplete="tel" maxLength={L.phone} value={form.phone} onChange={set("phone")} required />
        </Field>
        {undergrad ? (
          <Field id="apply-undergrad" label={stage === "OTHER" ? "School or Organization" : "Undergraduate School"}>
            <input className="input" maxLength={L.undergradSchool} placeholder={stage === "OTHER" ? "e.g. Johns Hopkins University" : "e.g. Brown University"} value={form.undergradSchool} onChange={set("undergradSchool")} required />
          </Field>
        ) : (
          <MedicalSchoolPicker value={form.medicalSchool} onChange={(v) => setForm({ ...form, medicalSchool: v })} help="" />
        )}
      </div>
      {undergrad ? (
        <MedicalSchoolPicker label="Medical School (Optional)" value={form.medicalSchool} onChange={(v) => setForm({ ...form, medicalSchool: v })} help={stage === "GAP_YEAR" ? "If you've been accepted." : stage === "OTHER" ? "If you have one." : "The medical school your BS/MD program leads to."} />
      ) : (
        <Field id="apply-residency" label="Residency" optional>
          <input className="input" maxLength={L.residency} placeholder="e.g. Internal Medicine, PGY-2" value={form.residency} onChange={set("residency")} />
        </Field>
      )}

      {/* The word count turns into the error line (red) once it's too long. */}
      <Field
        id="apply-blurb"
        label="About You"
        help={words > BLURB_MAX_WORDS ? undefined : <span aria-live="polite">{words} / {BLURB_MAX_WORDS} words{words < BLURB_MIN_WORDS ? ` (at least ${BLURB_MIN_WORDS})` : ""}</span>}
        error={words > BLURB_MAX_WORDS ? <span aria-live="polite">{words} / {BLURB_MAX_WORDS} words</span> : undefined}
      >
        <textarea className="input" rows={5} maxLength={L.blurbChars} value={form.blurb} onChange={set("blurb")}
          placeholder="Your path into medicine, what you'd like to help students with, and any admissions experience (interviewing, essay review, tutoring…)."
          required />
      </Field>

      <div className="field">
        <span className="field-label">Resume</span>
        <input ref={fileRef} type="file" accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          style={{ display: "none" }} onChange={(e) => pickResume(e.target.files?.[0] || null)} />
        {resume ? (
          <div className="between small" style={{ gap: 8 }}>
            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>📎 {resume.name}</span>
            <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => { setResume(null); if (fileRef.current) fileRef.current.value = ""; }}>Remove</button>
          </div>
        ) : (
          <button type="button" className="btn btn-sm" style={{ alignSelf: "flex-start" }} onClick={() => fileRef.current?.click()}>Choose File</button>
        )}
        <span className="field-help">PDF or Word, up to 5MB.</span>
      </div>

      {/* Hidden from people; only bots fill this in. */}
      <Honeypot value={honeypot} onChange={setHoneypot} />

      {error && <Alert tone="danger" style={{ marginBottom: 14 }}>{error}</Alert>}
      <button className="btn btn-primary btn-lg btn-block" disabled={!ready || busy}>
        {status === "uploading" ? "Uploading Resume…" : status === "sending" ? "Sending…" : "Submit Application"}
      </button>
      <RecaptchaNotice />
    </form>
  );
}
