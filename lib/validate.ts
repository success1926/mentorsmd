// Small shared input checks. Every API route receives raw JSON from the
// browser, which anyone can edit - so types, lengths, and formats are
// verified here on the server, never assumed.

export const LIMITS = {
  messageBody: 5000, // also keeps live-update events small
  gigTitle: 120,
  gigDescription: 5000,
  gigDuration: 60,
  name: 100,
  bio: 3000,
  credential: 200,
  reviewComment: 2000,
  awayNote: 300,
  reason: 1000,
};

export function normalizeEmail(email: unknown): string | null {
  if (typeof email !== "string") return null;
  const e = email.trim().toLowerCase();
  if (e.length > 254 || !/^[\x21-\x3f\x41-\x7e]+@[^\s@]+\.[^\s@]+$/.test(e)) return null;
  return e;
}

export function isNonEmptyString(value: unknown, max: number): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= max;
}

// Returns a valid Date, or null for garbage input / dates outside the
// allowed window (default: from now to 1 year out).
export function parseDate(value: unknown, opts: { allowPast?: boolean; maxDaysAhead?: number } = {}): Date | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const d = new Date(value);
  if (isNaN(d.getTime())) return null;
  const now = Date.now();
  // Allow up to a day in the past so "today" in any timezone still works.
  if (!opts.allowPast && d.getTime() < now - 24 * 60 * 60 * 1000) return null;
  if (d.getTime() > now + (opts.maxDaysAhead ?? 365) * 24 * 60 * 60 * 1000) return null;
  return d;
}

export const PASSWORD_RULE = "Password must be at least 8 characters";

export function isValidNewPassword(pw: unknown): pw is string {
  return typeof pw === "string" && pw.trim().length >= 8 && pw.length <= 200;
}
