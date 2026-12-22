// Rules for the public mentor application form, shared by the form and
// its API routes so the browser and the server agree.

export const BLURB_MIN_WORDS = 20;
export const BLURB_MAX_WORDS = 100;
export const RESUME_MAX_BYTES = 5 * 1024 * 1024; // 5MB

// PDF or Word only.
export const RESUME_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

export const APPLICATION_LIMITS = {
  name: 100,
  email: 254,
  phone: 30,
  medicalSchool: 150,
  undergradSchool: 120,
  residency: 150,
  blurbChars: 1500,
};

// "Where are you now?" on the application. MEDICAL is stored as empty, like
// every application from before these options.
export const APPLICATION_STAGES = [
  { value: "MEDICAL", label: "Medical Student or Resident" },
  { value: "UNDERGRAD", label: "Undergrad (BS/MD)" },
  { value: "GAP_YEAR", label: "Gap Year" },
  { value: "OTHER", label: "Something Else" },
] as const;
export type ApplicationStage = (typeof APPLICATION_STAGES)[number]["value"];

// The applicant's stage: older rows have none, and a college means BS/MD.
export function applicantStage(app: { trainingStage?: string | null; undergradSchool?: string | null }): ApplicationStage {
  if (app.trainingStage === "UNDERGRAD" || app.trainingStage === "GAP_YEAR" || app.trainingStage === "OTHER") return app.trainingStage;
  return app.undergradSchool ? "UNDERGRAD" : "MEDICAL";
}

// The applicant's school as the team reads it (admin, emails, Sheet, CSV).
export function applicationSchool(app: { trainingStage?: string | null; medicalSchool?: string | null; undergradSchool?: string | null }): string {
  const stage = applicantStage(app);
  // A school they didn't give is left out.
  const line = (...parts: (string | null | undefined)[]) => parts.map((p) => p?.trim()).filter(Boolean).join(", ");
  if (stage === "UNDERGRAD") return line(app.undergradSchool?.trim() ? `Undergrad at ${app.undergradSchool.trim()} (BS/MD)` : "Undergrad (BS/MD)", app.medicalSchool);
  if (stage === "GAP_YEAR") return line("Gap year", app.undergradSchool, app.medicalSchool);
  if (stage === "OTHER") return line("Other", app.undergradSchool, app.medicalSchool);
  return app.medicalSchool || "";
}

// An invited applicant can be invited again, or moved back to Pending, once
// their invite was cancelled (deleted) or ran out without being used.
export function canInviteAgain(app: { status: string }, invite: { status: string; expiresAt: Date | string } | null | undefined, now = Date.now()): boolean {
  if (app.status !== "INVITED") return false;
  if (!invite) return true;
  if (invite.status === "REDEEMED") return false;
  return invite.status !== "PENDING" || new Date(invite.expiresAt).getTime() < now;
}

export function countWords(text: string): number {
  const t = text.trim();
  return t ? t.split(/\s+/).length : 0;
}

export function resumeExtension(filename: string): string | null {
  const ext = filename.split(".").pop()?.toLowerCase() || "";
  return ext in RESUME_TYPES ? ext : null;
}

// Name of the hidden "website" field. Real people never see it, so a
// value in it means a bot filled in the form.
export const HONEYPOT_FIELD = "website";
