import crypto from "crypto";
import { getVercelOidcToken } from "@vercel/oidc";

// Google Play Integrity for the Android app's sign-in (Nov 2026): the
// Android twin of Apple App Attest (lib/appAttest.ts).
//
// Why: same as App Attest. /api/app/auth/login takes a password from
// anything on the internet, so the phone proves the request comes from the
// real MentorsMD app, installed from Google Play, on a genuine Android
// device. Google signs that verdict; scripts and modified copies can't.
//
// How it works (Play Integrity "standard requests"):
//   1. The app gets a one-time challenge from /api/app/attest/challenge
//      (the answer includes our Google Cloud project number).
//   2. It builds {"challenge","email"} (the same text an iPhone signs),
//      hashes it (SHA-256, hex) and asks Google Play for an integrity token
//      bound to that hash.
//   3. /api/app/auth/login sends the token to Google's decode API as our
//      service account (no key: see "Google access token"), then checks:
//      our package name, the hash matches this sign-in, the verdict is
//      fresh, the app is the one Play knows (PLAY_RECOGNIZED) and the
//      device passes MEETS_DEVICE_INTEGRITY. The challenge can be used once.
//
// Settings (Vercel, Production):
//   PLAY_INTEGRITY_PROJECT_NUMBER   Google Cloud project number linked to
//                                   the app in Play Console (digits)
//   PLAY_INTEGRITY_SERVICE_ACCOUNT  that project's service account email
//                                   (not a secret; there is no key)
//   PLAY_INTEGRITY_PROVIDER         the Google "workload identity" provider
//                                   that trusts Vercel, as
//                                   projects/<number>/locations/global/workloadIdentityPools/<pool>/providers/<provider>
//   PLAY_CERT_SHA256 (optional)     the Play app signing certificate's
//                                   SHA-256, to also pin the signing key
//   APP_ANDROID_ALLOW_UNVERIFIED=1  lets Android sign in WITHOUT this check
//                                   (test installs from a link, which Play
//                                   doesn't recognise). Turn off for launch.

export const androidPackage = () => process.env.APP_ANDROID_PACKAGE || "com.mentorsmd.app";
export const playProjectNumber = () => {
  const n = (process.env.PLAY_INTEGRITY_PROJECT_NUMBER || "").trim();
  return /^\d{5,20}$/.test(n) ? n : "";
};

export const playServiceAccount = () => {
  const email = (process.env.PLAY_INTEGRITY_SERVICE_ACCOUNT || "").trim();
  return /^[a-z0-9-]+@[a-z0-9.-]+\.gserviceaccount\.com$/.test(email) ? email : "";
};
export const playProvider = () => {
  const p = (process.env.PLAY_INTEGRITY_PROVIDER || "").trim();
  return /^projects\/\d+\/locations\/global\/workloadIdentityPools\/[a-z0-9-]+\/providers\/[a-z0-9-]+$/.test(p) ? p : "";
};

export const playConfigured = () => !!playProjectNumber() && !!playServiceAccount() && !!playProvider();
export const androidUnverifiedAllowed = () => process.env.APP_ANDROID_ALLOW_UNVERIFIED === "1";

// The request hash the app asks Google to bind into the token.
export const playRequestHash = (clientData: string) => crypto.createHash("sha256").update(clientData, "utf8").digest("hex");

// ---- Google access token (no key; cached until shortly before it ends) ----
//
// Google blocks service account key files for our organization, so there is
// no secret to store. Instead (workload identity federation):
//   1. Vercel signs a short-lived token saying "this is the live mentorsmd
//      project" (getVercelOidcToken).
//   2. Google swaps it for a federated token. The provider only accepts
//      this project's production deployments.
//   3. That token may act as the Play Integrity service account, and
//      nothing else, for up to an hour.

let cached: { token: string; until: number } | null = null;
const GOOGLE_WAIT_MS = 10_000;

// Tests swap in a fake Vercel token.
let vercelToken = (audience: string): Promise<string> => getVercelOidcToken({ audience, signal: AbortSignal.timeout(GOOGLE_WAIT_MS) });
export function setVercelTokenForTests(fake: (audience: string) => Promise<string>) {
  vercelToken = fake;
  cached = null;
}

async function accessToken(): Promise<string> {
  if (cached && cached.until > Date.now()) return cached.token;
  const provider = playProvider();
  const account = playServiceAccount();
  if (!provider || !account) throw new Error("PLAY_INTEGRITY_PROVIDER or PLAY_INTEGRITY_SERVICE_ACCOUNT is not set");

  const swap = await fetch("https://sts.googleapis.com/v1/token", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      grantType: "urn:ietf:params:oauth:grant-type:token-exchange",
      audience: `//iam.googleapis.com/${provider}`,
      scope: "https://www.googleapis.com/auth/cloud-platform",
      requestedTokenType: "urn:ietf:params:oauth:token-type:access_token",
      subjectTokenType: "urn:ietf:params:oauth:token-type:jwt",
      subjectToken: await vercelToken(`https://iam.googleapis.com/${provider}`),
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(GOOGLE_WAIT_MS),
  });
  const s: any = await swap.json().catch(() => ({}));
  if (!swap.ok || typeof s.access_token !== "string") throw new Error(`Google refused Vercel's token (${swap.status} ${s.error || ""})`);

  const act = await fetch(`https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${encodeURIComponent(account)}:generateAccessToken`, {
    method: "POST",
    headers: { authorization: `Bearer ${s.access_token}`, "content-type": "application/json" },
    body: JSON.stringify({ scope: ["https://www.googleapis.com/auth/playintegrity"], lifetime: "3600s" }),
    cache: "no-store",
    signal: AbortSignal.timeout(GOOGLE_WAIT_MS),
  });
  const a: any = await act.json().catch(() => ({}));
  if (!act.ok || typeof a.accessToken !== "string") throw new Error(`Google refused the service account (${act.status} ${a.error?.status || ""})`);
  const ends = Date.parse(a.expireTime);
  cached = { token: a.accessToken, until: (Number.isFinite(ends) ? ends : Date.now() + 3600_000) - 10 * 60_000 };
  return a.accessToken;
}

// Tests swap in a fake decoder.
type Decoder = (token: string) => Promise<any>;
let decoder: Decoder | null = null;
export function setPlayDecoderForTests(fake: Decoder | null) {
  decoder = fake;
}

// Google's verdict for a token (tokenPayloadExternal), or throws.
export async function decodePlayToken(token: string): Promise<any> {
  if (decoder) return decoder(token);
  const res = await fetch(`https://playintegrity.googleapis.com/v1/${encodeURIComponent(androidPackage())}:decodeIntegrityToken`, {
    method: "POST",
    headers: { authorization: `Bearer ${await accessToken()}`, "content-type": "application/json" },
    body: JSON.stringify({ integrity_token: token }),
    cache: "no-store",
    signal: AbortSignal.timeout(GOOGLE_WAIT_MS),
  });
  const j: any = await res.json().catch(() => ({}));
  if (!res.ok || !j.tokenPayloadExternal) throw new Error(`Play Integrity decode refused (${res.status})`);
  return j.tokenPayloadExternal;
}

// ---- The verdict rules (pure, so they're easy to test) ----

export const PLAY_MAX_AGE_MS = 10 * 60_000;

// null = passes; otherwise a short reason (logged, never shown).
export function playVerdictProblem(v: any, expectedHash: string, now = Date.now()): string | null {
  const pkg = androidPackage();
  const req = v?.requestDetails || {};
  if (req.requestPackageName !== pkg) return "package";
  if (req.requestHash !== expectedHash) return "hash";
  const ts = Number(req.timestampMillis);
  if (!Number.isFinite(ts) || Math.abs(now - ts) > PLAY_MAX_AGE_MS) return "stale";
  const app = v?.appIntegrity || {};
  if (app.appRecognitionVerdict !== "PLAY_RECOGNIZED") return "app";
  if (app.packageName !== pkg) return "app-package";
  const pin = (process.env.PLAY_CERT_SHA256 || "").trim();
  if (pin) {
    const norm = (s: string) => s.replace(/[:\s]/g, "").toLowerCase();
    const want = norm(/^[0-9a-f:\s]+$/i.test(pin) ? pin : Buffer.from(pin, "base64url").toString("hex"));
    const got = (Array.isArray(app.certificateSha256Digest) ? app.certificateSha256Digest : []).map((d: string) => Buffer.from(String(d), "base64url").toString("hex"));
    if (!got.includes(want)) return "certificate";
  }
  const device: string[] = Array.isArray(v?.deviceIntegrity?.deviceRecognitionVerdict) ? v.deviceIntegrity.deviceRecognitionVerdict : [];
  if (!device.includes("MEETS_DEVICE_INTEGRITY") && !device.includes("MEETS_STRONG_INTEGRITY")) return "device";
  return null;
}
