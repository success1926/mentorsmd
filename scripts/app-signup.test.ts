// Checks for sign-up in the phone app (/api/app/auth/signup and
// lib/studentSignup.ts).
// Run:  npx -y tsx --test scripts/app-signup.test.ts
// No database or email is touched: the few prisma calls are replaced below.
import { test } from "node:test";
import assert from "node:assert/strict";

process.env.NEXTAUTH_SECRET = "test-secret-for-app-signup-checks-only";

function setEnv(env: Record<string, string>) {
  for (const k of ["VERCEL_ENV", "APP_SIGN_IN", "APPLE_TEAM_ID", "PLAY_INTEGRITY_PROJECT_NUMBER", "PLAY_INTEGRITY_SERVICE_ACCOUNT", "PLAY_INTEGRITY_PROVIDER", "APP_ANDROID_ALLOW_UNVERIFIED", "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "RESEND_API_KEY"]) delete process.env[k];
  Object.assign(process.env, env);
}

let made: any[] = [];
let consents: any[] = [];
let accepted: any[] = [];
let links = 0;
let attempts = 0;
let existing: any = null;
async function load() {
  const { prisma } = await import("../lib/prisma");
  const p = prisma as any;
  made = []; consents = []; accepted = []; links = 0; attempts = 0; existing = null;
  p.$queryRaw = async () => [{ count: ++attempts / 2 }];
  p.$executeRaw = async () => 0;
  p.$transaction = async (work: any) => (typeof work === "function" ? work(p) : Promise.all(work));
  p.user = {
    findUnique: async () => existing,
    findFirst: async () => existing,
    create: async ({ data }: any) => { made.push(data); return { id: "u1", ...data }; },
    update: async () => ({}),
  };
  p.activityEvent = { create: async () => ({}), findFirst: async () => null, updateMany: async () => ({ count: 0 }) };
  p.legalDocument = { findMany: async () => [] };
  p.legalAcceptance = { createMany: async ({ data }: any) => { accepted.push(...data); return { count: data.length }; } };
  p.parentConsent = { updateMany: async () => ({ count: 0 }), create: async ({ data }: any) => { consents.push(data); return data; } };
  p.emailVerificationToken = { create: async () => { links++; return {}; } };
  p.emailTemplate = { findUnique: async () => null };
  p.emailLog = { create: async () => ({}) };
  const { POST } = await import("../app/api/app/auth/signup/route");
  return (body: any) => POST(new Request("https://x.test/api/app/auth/signup", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.9" }, body: JSON.stringify(body) }));
}

const yearsAgo = (n: number) => `${new Date().getUTCFullYear() - n}-01-01`;
const ADULT = { name: "Test Student", email: "New@Example.com ", password: "longenough1", dateOfBirth: yearsAgo(25), agreed: true, platform: "IOS" };
const parent = { parentName: "Pat Parent", parentEmail: "pat@example.com", parentPhone: "555 010 0199" };
const answer = async (r: Response) => ({ status: r.status, body: await r.json() });

test("live site: no phone proof, no account", async () => {
  setEnv({ VERCEL_ENV: "production", APP_SIGN_IN: "1", APPLE_TEAM_ID: "ABCDE12345" });
  const post = await load();
  const ios = await answer(await post(ADULT));
  assert.equal(ios.status, 403);
  assert.equal(ios.body.code, "ATTEST_MISSING");
  const android = await answer(await post({ ...ADULT, platform: "ANDROID" }));
  assert.equal(android.body.code, "ATTEST_PLATFORM");
  assert.equal(made.length, 0);
});

test("live site: the Android test-install switch doesn't open sign-up", async () => {
  setEnv({ VERCEL_ENV: "production", APP_SIGN_IN: "1", APPLE_TEAM_ID: "ABCDE12345", APP_ANDROID_ALLOW_UNVERIFIED: "1" });
  const post = await load();
  const r = await answer(await post({ ...ADULT, platform: "ANDROID" }));
  assert.equal(r.status, 403);
  assert.equal(r.body.code, "USE_WEBSITE");
  assert.equal(made.length, 0);
});

test("live site: off while app sign-in is off", async () => {
  setEnv({ VERCEL_ENV: "production" });
  const post = await load();
  assert.equal((await post(ADULT)).status, 404);
});

test("the phone's proof is checked before whether the email has an account", async () => {
  setEnv({ VERCEL_ENV: "production", APP_SIGN_IN: "1", APPLE_TEAM_ID: "ABCDE12345" });
  const post = await load();
  existing = { id: "someone" };
  assert.equal((await answer(await post(ADULT))).body.code, "ATTEST_MISSING");
});

test("an adult gets an account, the agreement is recorded and a confirm link is made", async () => {
  setEnv({});
  const post = await load();
  const r = await answer(await post(ADULT));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(made.length, 1);
  assert.equal(made[0].email, "new@example.com");
  assert.equal(made[0].role, "BUYER");
  assert.equal(made[0].signupSource, "app");
  assert.equal(made[0].minorStatus, null);
  assert.notEqual(made[0].passwordHash, ADULT.password);
  assert.deepEqual(accepted.map((a) => a.kind), ["TERMS", "PRIVACY", "COMMUNITY_GUIDELINES"]);
  assert.equal(links, 1);
  assert.equal(consents.length, 0);
  assert.equal("passwordHash" in r.body, false);
});

test("the website's rules: agreement, age, parent, password, role", async () => {
  setEnv({});
  const post = await load();
  const no = async (patch: any) => {
    attempts = 0;
    const r = await answer(await post({ ...ADULT, ...patch }));
    assert.equal(r.status, 400, JSON.stringify(patch));
    return r.body;
  };
  await no({ agreed: false });
  await no({ password: "short" });
  await no({ name: "  " });
  await no({ email: "nope" });
  await no({ dateOfBirth: "01/02/2004" });
  assert.equal((await no({ dateOfBirth: yearsAgo(10) })).code, "UNDER_13");
  await no({ dateOfBirth: yearsAgo(15) });
  await no({ dateOfBirth: yearsAgo(15), ...parent, parentEmail: "new@example.com" });
  assert.equal(made.length, 0);
  attempts = 0;
  const teen = await answer(await post({ ...ADULT, dateOfBirth: yearsAgo(15), ...parent, role: "ADMIN" }));
  assert.equal(teen.status, 200);
  assert.equal(teen.body.minor, true);
  assert.equal(made[0].role, "BUYER");
  assert.equal(made[0].minorStatus, "PENDING");
  assert.equal(consents[0].parentEmail, "pat@example.com");
});

test("an email that already has an account is refused, as on the website", async () => {
  setEnv({});
  const post = await load();
  existing = { id: "someone" };
  const r = await answer(await post(ADULT));
  assert.equal(r.status, 409);
  assert.equal(made.length, 0);
});

test("too many tries from one connection are refused", async () => {
  setEnv({});
  const post = await load();
  attempts = 60;
  assert.equal((await post(ADULT)).status, 429);
  assert.equal(made.length, 0);
});

test("the app's own copy of the rules", async () => {
  const s = await import("../mobile/src/lib/signup");
  assert.equal(s.dobDigits("01152004"), "01/15/2004");
  assert.equal(s.dobDigits("0115"), "01/15");
  assert.equal(s.dobToIso("01/15/2004"), "2004-01-15");
  assert.equal(s.parseDob(s.dobToIso("02/31/2004")), null);
  assert.equal(s.ageOn(s.parseDob("2000-06-15")!, new Date("2018-06-14T12:00:00Z")), 17);
  assert.equal(s.ageOn(s.parseDob("2000-06-15")!, new Date("2018-06-15T12:00:00Z")), 18);
});
