import bcrypt from "bcrypt";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { LIMITS, isNonEmptyString, normalizeEmail, isValidNewPassword, PASSWORD_RULE } from "@/lib/validate";
import { isValidTimeZone } from "@/lib/tz";
import { requestMeta, recordAcceptances, recordOnsiteRules } from "@/lib/legal";
import { RESERVED_NAME_ERROR, isReservedName } from "@/lib/reservedNames";
import { sendVerificationLink } from "@/lib/emailVerification";
import { ADULT_AGE, MIN_AGE, UNDER_13_MESSAGE, ageOn, parseDob, requiredKindsFor } from "@/lib/legalKinds";
import { cleanParentInfo, startParentConsent } from "@/lib/minors";
import { recordSignup, signupAttribution } from "@/lib/activity";

// Makes a student account: the one set of rules behind the website's form
// (/api/signup/buyer) and the phone app's (/api/app/auth/signup). Each route
// does its own bot check and rate limits first (reCAPTCHA on the website,
// App Attest / Play Integrity in the app).
// Phase 5: the agreement checkbox and date of birth are required. Under 13
// can't sign up; 13-17 give a parent or guardian, whose consent is needed
// before the account can message or book. A "confirm your email" link goes
// out right away (needed before the first message).
export async function createStudentAccount(req: Request, body: any, source: string | null = null): Promise<{ status: number; body: Record<string, unknown> }> {
  const { email: rawEmail, password, name, timeZone } = body;
  const no = (error: string, status = 400, code?: string) => ({ status, body: { error, ...(code ? { code } : {}) } });

  // Emails are stored lowercase so "Jane@x.com" and "jane@x.com" can't
  // become two separate accounts (and login matches either spelling).
  const email = normalizeEmail(rawEmail);
  if (!email) return no("Enter a valid email address");
  if (!isNonEmptyString(name, LIMITS.name)) return no("Enter your name");
  if (isReservedName(name)) return no(RESERVED_NAME_ERROR);
  if (!isValidNewPassword(password)) return no(PASSWORD_RULE);

  if (body.agreed !== true) return no("Please agree to the Terms of Service, Privacy Policy and Community Guidelines");
  const dob = parseDob(body.dateOfBirth);
  if (!dob) return no("Enter your date of birth");
  const age = ageOn(dob);
  if (age < MIN_AGE) return no(UNDER_13_MESSAGE, 400, "UNDER_13");
  const minor = age < ADULT_AGE;
  const parent = minor ? cleanParentInfo(body, email) : null;
  if (parent && "error" in parent) return no(parent.error);

  const existing = await prisma.user.findFirst({ where: { email }, select: { id: true } });
  if (existing) return no("An account with that email already exists", 409);

  const passwordHash = await bcrypt.hash(password, 12);

  try {
    const user = await prisma.user.create({
      data: {
        email, name: name.trim(), passwordHash, role: "BUYER", timeZone: isValidTimeZone(timeZone) ? timeZone : null,
        dateOfBirth: dob,
        minorStatus: minor ? "PENDING" : null,
        // Where they first came from (#83), from the first-visit cookie.
        ...signupAttribution(req.headers.get("cookie"), source),
      },
    });
    await recordSignup(user.id, req.headers.get("cookie"), user.signupSource);
    await recordAcceptances(user, requiredKindsFor("BUYER"), "SIGNUP", requestMeta(req)).catch((err) => console.error("Couldn't record the signup agreement:", err));
    // Older apps don't show the rules at sign-up; the pop-up asks those people later.
    if (body.rules === true) await recordOnsiteRules(user, "SIGNUP", requestMeta(req)).catch((err) => console.error("Couldn't record the on-site rules:", err));
    if (parent && !("error" in parent)) await startParentConsent(user, parent);
    try {
      await sendVerificationLink(user);
    } catch (err) {
      console.error("Couldn't send the confirm-your-email link:", err);
    }
    return { status: 200, body: { id: user.id, email: user.email, name: user.name, minor } };
  } catch (err) {
    // Two signups for the same email at the same instant.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return no("An account with that email already exists", 409);
    throw err;
  }
}
