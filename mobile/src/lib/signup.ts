// The website's sign-up rules (lib/legalKinds.ts and
// components/SignupFields.tsx): keep the two the same. The website checks
// them again; these only save people a trip.
export const MIN_AGE = 13;
export const ADULT_AGE = 18;
export const UNDER_13_MESSAGE = "Sorry, you need to be at least 13 years old to use MentorsMD.";

export function parseDob(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const d = new Date(`${value}T00:00:00Z`);
  if (isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) return null;
  if (d.getUTCFullYear() < 1900 || d.getTime() > Date.now()) return null;
  return d;
}

// Whole years old on `now` (UTC dates).
export function ageOn(dob: Date, now = new Date()): number {
  let age = now.getUTCFullYear() - dob.getUTCFullYear();
  const m = now.getUTCMonth() - dob.getUTCMonth();
  if (m < 0 || (m === 0 && now.getUTCDate() < dob.getUTCDate())) age--;
  return age;
}

// Adds the slashes while typing: "01152004" -> "01/15/2004".
export function dobDigits(text: string): string {
  const d = text.replace(/\D/g, "").slice(0, 8);
  if (d.length <= 2) return d;
  return d.length <= 4 ? `${d.slice(0, 2)}/${d.slice(2)}` : `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}`;
}
// "01/15/2004" -> "2004-01-15" ("" until it's complete).
export function dobToIso(text: string): string {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text);
  return m ? `${m[3]}-${m[1]}-${m[2]}` : "";
}

export const parentComplete = (p: { parentName: string; parentEmail: string; parentPhone: string }) =>
  !!p.parentName.trim() && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.parentEmail.trim()) && p.parentPhone.replace(/\D/g, "").length >= 7;
