// Demo accounts (Dec 2026): made up people used to test the app and given to
// Apple's and Google's reviewers. Only demo logins may see them: demo
// students find, open, message and book demo mentors only, and nobody else
// (visitors, real students and mentors, Admin lists and totals) sees any of
// it. Safe to import anywhere (no database code; see lib/realOnly.ts).
//
// A demo account is one whose id starts with "demo_". Ids are made by the
// database, so nobody can sign up as one.
export const DEMO_PREFIX = "demo_";
export const isDemo = (userId: string | null | undefined) => !!userId && userId.startsWith(DEMO_PREFIX);

// Demo people only meet demo people, and real people only real ones.
export const canMeet = (a: string | null | undefined, b: string | null | undefined) => isDemo(a) === isDemo(b);
export const DEMO_ONLY = "Demo accounts can only contact demo mentors.";

// Demo mentors are never listed (paused, profile not finished), except to a
// demo student.
export const listedForDemo = (viewerId: string | null | undefined, mentor: { id: string; safetyHoldAt?: Date | null }) =>
  isDemo(viewerId) && isDemo(mentor.id) && !mentor.safetyHoldAt;
