import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { normalizeEmail } from "@/lib/validate";
import { PRIVATE_BUCKET, fileSize, isOurPath, readFile, removeFiles } from "@/lib/storage";
import { sendApplicationEmail, sendApplicationReceivedEmail, SITE_URL } from "@/lib/email";
import {
  APPLICATION_LIMITS as L,
  BLURB_MAX_WORDS,
  BLURB_MIN_WORDS,
  HONEYPOT_FIELD,
  RESUME_MAX_BYTES,
  applicationSchool,
  countWords,
  resumeExtension,
  APPLICATION_STAGES,
 } from "@/lib/applicationRules";
import { applicationLimitError, ipHashFor } from "@/lib/applications";
import { RATE_LIMITS, rateLimit, tooMany } from "@/lib/rateLimit";
import { clientIp, ipKey, runAfterResponse } from "@/lib/request";
import { SHEET_TABS, logToSheet } from "@/lib/sheets";
import { RECAPTCHA_FAILED, verifyRecaptcha } from "@/lib/recaptcha";

function text(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const t = value.trim();
  return t && t.length <= max ? t : null;
}

// Public: the "Apply to mentor" form at /become-a-mentor#apply. Saves the
// application, emails it to the MentorsMD team (resume attached, reply-to
// the applicant), sends the applicant a confirmation and copies it to the
// team's Google Sheet (lib/sheets.ts).
export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid request" }, { status: 400 });

  // Honeypot: a hidden field only bots fill in. Pretend it worked so the
  // bot doesn't learn anything, but save and send nothing.
  if (body[HONEYPOT_FIELD]) return NextResponse.json({ ok: true });

  const burst = await rateLimit(RATE_LIMITS.applicationsPerIpHour, ipKey(req));
  if (!burst.ok) return tooMany(burst.retryAfterSec, "Too many applications from this connection. Please try again later.");
  if (!(await verifyRecaptcha(body.recaptchaToken, "mentor_application", clientIp(req)))) {
    return NextResponse.json({ error: RECAPTCHA_FAILED }, { status: 400 });
  }

  const name = text(body.name, L.name);
  const email = normalizeEmail(body.email);
  const phone = text(body.phone, L.phone);
  // Undergrads (BS/MD), gap years and others give their own school; for
  // them the medical school is optional and there's no residency.
  const stage = APPLICATION_STAGES.find((s) => s.value === body.stage)?.value ?? "MEDICAL";
  const undergrad = stage !== "MEDICAL";
  const undergradSchool = undergrad ? text(body.undergradSchool, L.undergradSchool) : null;
  const medicalSchool = text(body.medicalSchool, L.medicalSchool);
  const residency = !undergrad && typeof body.residency === "string" && body.residency.trim() ? text(body.residency, L.residency) : null;
  const blurb = text(body.blurb, L.blurbChars);
  // Storage path from /api/applications/resume (field name kept from the
  // Vercel Blob days).
  const resumeUrl = body.resumeUrl;
  const resumeName = text(body.resumeName, 150) || "resume";

  if (!name) return NextResponse.json({ error: "Please enter your name." }, { status: 400 });
  if (!email) return NextResponse.json({ error: "Please enter a valid email address." }, { status: 400 });
  if (!phone || !/^[+()\d\s.-]{7,30}$/.test(phone)) return NextResponse.json({ error: "Please enter a valid phone number." }, { status: 400 });
  if (undergrad && !undergradSchool) return NextResponse.json({ error: stage === "OTHER" ? "Please enter your school or organization." : "Please enter your undergraduate school." }, { status: 400 });
  if (!undergrad && !medicalSchool) return NextResponse.json({ error: "Please enter your medical school." }, { status: 400 });
  if (!undergrad && typeof body.residency === "string" && body.residency.trim() && !residency) {
    return NextResponse.json({ error: "Residency is too long." }, { status: 400 });
  }
  const words = blurb ? countWords(blurb) : 0;
  if (!blurb || words < BLURB_MIN_WORDS || words > BLURB_MAX_WORDS) {
    return NextResponse.json({ error: `Tell us about yourself in ${BLURB_MIN_WORDS} to ${BLURB_MAX_WORDS} words.` }, { status: 400 });
  }

  // The resume must be a file uploaded through /api/applications/resume.
  if (!isOurPath(resumeUrl, "applications") || !resumeExtension(resumeUrl)) {
    return NextResponse.json({ error: "Please upload your resume (PDF or Word)." }, { status: 400 });
  }
  // Each upload belongs to one application: a file already sent with
  // another application can't be reused (QC Dec 22).
  if (await prisma.mentorApplication.findFirst({ where: { resumeUrl }, select: { id: true } })) {
    return NextResponse.json({ error: "Please upload your resume again." }, { status: 400 });
  }

  const ipHash = ipHashFor(req);
  const limit = await applicationLimitError(ipHash, email);
  if (limit) return NextResponse.json({ error: limit }, { status: 429 });

  // Double-check the real size in storage (the upload link can't limit it
  // to 5MB by itself), then read the file so it can be attached to the
  // email. If reading fails, the email still goes out with a link.
  const size = await fileSize(PRIVATE_BUCKET, resumeUrl);
  if (size === null) return NextResponse.json({ error: "Please upload your resume (PDF or Word)." }, { status: 400 });
  if (size === 0) {
    await removeFiles(PRIVATE_BUCKET, [resumeUrl]);
    return NextResponse.json({ error: "Your resume file is empty. Please pick another." }, { status: 400 });
  }
  if (size > RESUME_MAX_BYTES) {
    await removeFiles(PRIVATE_BUCKET, [resumeUrl]);
    return NextResponse.json({ error: "Your resume is larger than 5MB." }, { status: 400 });
  }
  let attachment: { filename: string; content: Buffer } | undefined;
  try {
    const content = await readFile(resumeUrl);
    if (content) attachment = { filename: resumeName, content };
  } catch (err) {
    console.error("Couldn't read the resume for the application email:", err);
  }

  const application = await prisma.mentorApplication.create({
    data: { name, email, phone, trainingStage: stage === "MEDICAL" ? null : stage, medicalSchool: medicalSchool || "", undergradSchool, residency, blurb, resumeUrl, resumeName, ipHash },
  });

  // Résumés are private: the email's link goes through an admin-only route.
  const resumeLink = `${SITE_URL}/api/admin/applications/${application.id}/resume`;
  // A copy in the team's Google Sheet, if it's set up (lib/sheets.ts). The
  // résumé itself stays private: the Sheet gets the admin-only link.
  runAfterResponse(() =>
    logToSheet(SHEET_TABS.application, {
      Name: name,
      Email: email,
      Phone: phone,
      "Medical school": applicationSchool(application),
      Residency: residency || "",
      "About them": blurb,
      "Résumé (admins only)": resumeLink,
      "Admin link": `${SITE_URL}/admin/leads?tab=APPLICATION&open=${application.id}`,
    })
  );
  try {
    await sendApplicationEmail(application, `${SITE_URL}/admin/applications`, resumeLink, attachment);
  } catch (err) {
    console.error("Failed to send the application email to the team:", err);
    // Fall back to a link if the attachment was the problem.
    if (attachment) {
      await sendApplicationEmail(application, `${SITE_URL}/admin/applications`, resumeLink).catch((e) => console.error("Retry without attachment failed:", e));
    }
  }
  try {
    await sendApplicationReceivedEmail(email, name);
  } catch (err) {
    console.error("Failed to send the application confirmation:", err);
  }

  return NextResponse.json({ ok: true });
}
