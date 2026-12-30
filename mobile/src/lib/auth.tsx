import * as Device from "expo-device";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { attestForLogin, forgetAttestKey } from "./attest";
import { api, ApiError, clearTokens, platform, saveTokens, saveTrustToken, savedUser, setSignedOutHandler, takeRefreshTokenForSignOut, trustToken, withoutRefresh, type AppUser } from "./api";
import { liveCache } from "./live";
import { clearCompare } from "./match";

// Who is signed in. Restored from the phone's secure storage on launch;
// cleared when the website says the session is over (signed out elsewhere,
// account removed, 30 days unused).
export type Challenge = { challenge: string; method: "TOTP" | "EMAIL"; email: string };
type SignInResult = { status: "signed-in"; user: AppUser } | ({ status: "needs-code" } & Challenge);

export type SignUpForm = { name: string; email: string; password: string; dateOfBirth: string; agreed: boolean; rules: boolean; timeZone?: string; parentName?: string; parentEmail?: string; parentPhone?: string };

type Ctx = {
  user: AppUser | null;
  ready: boolean;
  signIn: (email: string, password: string) => Promise<SignInResult>;
  // Creates a student account on the website; doesn't sign in.
  signUp: (form: SignUpForm) => Promise<void>;
  sendCode: (challenge: string, auto?: boolean) => Promise<void>;
  verify: (challenge: string, method: "TOTP" | "EMAIL", code: string, trust: boolean) => Promise<AppUser>;
  // To the same person's other account (student <-> mentor).
  switchSide: (role: "BUYER" | "SELLER") => Promise<SignInResult>;
  signOut: () => Promise<void>;
  // After deleting the account: forget everything on this phone.
  forget: () => Promise<void>;
};
const AuthCtx = createContext<Ctx | null>(null);

const TEAM_ONLY = "Team accounts use the MentorsMD website. Students and mentors can sign in here.";
// The website refuses team (admin) accounts; if one gets through anyway,
// end that session rather than keep it on the phone.
const endUnusedSession = (refreshToken: string) => api("/api/app/auth/logout", { auth: false, body: { refreshToken } }).catch(() => {});

// Another person (or their other account): nothing they looked at stays.
const forgetBrowsing = () => {
  clearCompare();
  liveCache.clear();
};

const deviceName = () => [Device.deviceName || Device.modelName || "Phone", "MentorsMD app"].join(" · ").slice(0, 80);

// Runs something that proves this phone to the website. If the website
// doesn't know this phone's key (database reset, or the key was removed):
// make a new one and try once more.
async function withAttest<T>(send: () => Promise<T>): Promise<T> {
  try {
    return await send();
  } catch (e) {
    if (!(e instanceof ApiError && e.data?.code === "ATTEST_UNKNOWN_KEY")) throw e;
    await forgetAttestKey();
    return send();
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AppUser | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setSignedOutHandler(() => { forgetBrowsing(); setUser(null); });
    savedUser().then(async (u) => {
      // Signed in without an area here (a team account): sign out.
      if (u && !areaFor(u.role)) {
        const refreshToken = await takeRefreshTokenForSignOut();
        if (refreshToken) await endUnusedSession(refreshToken);
        u = null;
      }
      setUser(u);
      setReady(true);
    });
    return () => setSignedOutHandler(null);
  }, []);

  const signIn = useCallback(async (email: string, password: string): Promise<SignInResult> => {
    const r: any = await withAttest(async () =>
      api("/api/app/auth/login", { auth: false, body: { email: email.trim(), password, platform, deviceName: deviceName(), trustToken: (await trustToken()) || undefined, attest: await attestForLogin(email) } }));
    if (r.status === "needs-code") return { status: "needs-code", challenge: r.challenge, method: r.method, email: r.email };
    // No area in the app: don't keep the session (the screen says why).
    if (!areaFor(r.user.role)) {
      await endUnusedSession(r.refreshToken);
      return { status: "signed-in", user: r.user };
    }
    await saveTokens(r);
    setUser(r.user);
    return { status: "signed-in", user: r.user };
  }, []);

  const signUp = useCallback(async (form: SignUpForm) => {
    await withAttest(async () => api("/api/app/auth/signup", { auth: false, body: { ...form, platform, attest: await attestForLogin(form.email) }, late: "This is taking too long. Your account may have been created: try logging in before you sign up again." }));
  }, []);

  // auto: the first code, sent when the screen opens; the website skips it
  // when an earlier code is still good.
  const sendCode = useCallback(async (challenge: string, auto?: boolean) => {
    await api("/api/app/auth/two-step", { auth: false, body: { challenge, action: "send-code", ...(auto ? { auto: true } : {}) } });
  }, []);

  const verify = useCallback(async (challenge: string, method: "TOTP" | "EMAIL", code: string, trust: boolean) => {
    const r = await api("/api/app/auth/two-step", { auth: false, body: { challenge, action: "verify", method, code: code.replace(/\s/g, ""), trust } });
    if (!areaFor(r.user.role)) {
      await endUnusedSession(r.refreshToken);
      throw new ApiError(TEAM_ONLY, 403);
    }
    if (r.trustToken) await saveTrustToken(r.trustToken);
    // Switching accounts with a code: this phone's earlier session is
    // replaced. The new one is saved first, so a slow or lost connection
    // while ending the old one can't sign the person out.
    const earlier = await takeRefreshTokenForSignOut();
    await saveTokens(r);
    if (earlier) {
      forgetBrowsing();
      void endUnusedSession(earlier);
    }
    setUser(r.user);
    return r.user as AppUser;
  }, []);

  const switchSide = useCallback(async (role: "BUYER" | "SELLER"): Promise<SignInResult> => {
    const r: any = await withoutRefresh(async (token) => {
      const res = await api("/api/app/auth/switch", { token, body: { role }, late: "This is taking too long. Check your connection and try again. You may need to log in again." });
      if (res.status === "signed-in") await saveTokens(res);
      return res;
    });
    if (r.status === "needs-code") return { status: "needs-code", challenge: r.challenge, method: r.method, email: r.email };
    forgetBrowsing();
    setUser(r.user);
    return { status: "signed-in", user: r.user };
  }, []);

  const signOut = useCallback(async () => {
    // Waits for any refresh on its way first, so the token ended on the
    // website is the latest one and nothing writes tokens back afterwards.
    const refreshToken = await takeRefreshTokenForSignOut();
    // Signed out here right away, even with a slow connection.
    forgetBrowsing();
    setUser(null);
    if (refreshToken) void endUnusedSession(refreshToken);
  }, []);

  const forget = useCallback(async () => {
    await clearTokens();
    forgetBrowsing();
    setUser(null);
  }, []);

  const value = useMemo(() => ({ user, ready, signIn, signUp, sendCode, verify, switchSide, signOut, forget }), [user, ready, signIn, signUp, sendCode, verify, switchSide, signOut, forget]);
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}

export function useAuth() {
  const c = useContext(AuthCtx);
  if (!c) throw new Error("useAuth outside AuthProvider");
  return c;
}

// The area each account opens: students and parents (BUYER) the student
// area, mentors (SELLER) the mentor area. Admins use the website.
export const areaFor = (role: string) => (role === "SELLER" ? "/mentor" : role === "BUYER" ? "/student" : null);
