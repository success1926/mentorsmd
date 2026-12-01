"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { useSession } from "next-auth/react";
import { LogoMark } from "@/components/TopNav";
import { MOMENTS, WELCOME_SKIP, momentOn } from "@/lib/moments";
import { burst } from "@/lib/confetti";

// Moment 19 (lib/moments.ts): right after signing in, your initials pop up, the MentorsMD cap drops onto them with a
// little confetti and "You're in, <first name>", then the cover lifts away to show the page you landed on.
//
// How it knows you just signed in: the login page calls markWelcome() (password, Google button) and, when it can go
// straight to your page, startWelcome() so this plays at once while that page loads underneath. After a full page
// load (Google, the 2-step code) the <head> script sees the same note and covers the page from the first frame.
// The note lives in this tab only (sessionStorage) and lapses after 10 minutes.

const KEY = "mm-welcome";
const FRESH = 10 * 60 * 1000;
const EVT = "mm-welcome-start";

export function markWelcome() {
  if (!MOMENTS.signInWelcome) return;
  try { sessionStorage.setItem(KEY, String(Date.now())); } catch {}
}
export function startWelcome(name: string) {
  if (!momentOn("signInWelcome")) return;
  try { sessionStorage.removeItem(KEY); } catch {}
  window.dispatchEvent(new CustomEvent(EVT, { detail: name }));
}

const fresh = () => { try { const t = +(sessionStorage.getItem(KEY) || 0); return t > 0 && Date.now() - t < FRESH; } catch { return false; } };
const uncover = () => document.documentElement.classList.remove("mm-welcome-cover");

export function SignInWelcome() {
  const pathname = usePathname() || "/";
  const { data, status } = useSession();
  const [name, setName] = useState<string | null>(null);

  // Started by the login page itself.
  useEffect(() => {
    const on = (e: Event) => setName(String((e as CustomEvent).detail || ""));
    window.addEventListener(EVT, on);
    return () => window.removeEventListener(EVT, on);
  }, []);

  // Arrived on a page after signing in elsewhere (Google, the 2-step code).
  useEffect(() => {
    if (name !== null) return;
    if (!fresh() || WELCOME_SKIP.test(pathname) || !momentOn("signInWelcome")) { if (!WELCOME_SKIP.test(pathname)) uncover(); return; }
    if (status === "loading") return;
    const role = String((data?.user as any)?.role || "");
    if (status !== "authenticated" || role.endsWith("_2FA")) { uncover(); return; }
    try { sessionStorage.removeItem(KEY); } catch {}
    setName(data?.user?.name || "");
  }, [pathname, status, data, name]);

  return name === null ? null : <Welcome name={name} onDone={() => setName(null)} />;
}

function Welcome({ name, onDone }: { name: string; onDone: () => void }) {
  const ov = useRef<HTMLDivElement>(null);
  const first = name.trim().split(/\s+/)[0] || "";
  const initials = name.trim() ? name.trim().split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase() : "";

  // The overlay is on screen now, so the first-frame cover can go.
  useLayoutEffect(uncover, []);

  // Runs once (a ref, so React's development double-run doesn't restart it).
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const el = ov.current!;
    const av = el.querySelector(".mm-welcome-av")!, cap = el.querySelector(".mm-welcome-cap")!, hi = el.querySelector(".mm-welcome-hi")!;
    const anims: Animation[] = [];
    let over = false;
    const A = (t: Element, k: Keyframe[], o: KeyframeAnimationOptions) => { const a = t.animate(k, { fill: "both", ...o }); anims.push(a); return a.finished.catch(() => {}); };
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const finish = async (fast: boolean) => {
      if (over) return;
      over = true;
      window.removeEventListener("pointerdown", skip);
      window.removeEventListener("keydown", skip);
      if (fast) anims.forEach((a) => a.cancel());
      await A(el, [{ transform: "none" }, { transform: "translateY(-100%)" }], { duration: fast ? 300 : 650, easing: "cubic-bezier(.6,0,.2,1)" });
      onDone();
    };
    const skip = () => finish(true);
    window.addEventListener("pointerdown", skip, { once: true });
    window.addEventListener("keydown", skip, { once: true });
    (async () => {
      await A(av, [{ transform: "scale(0)" }, { transform: "scale(1.08)" }, { transform: "none" }], { duration: 450, easing: "cubic-bezier(.2,1.4,.4,1)" });
      if (over) return;
      await A(cap, [{ transform: "translateY(-260px) rotate(-30deg)", opacity: 1 }, { transform: "translateY(6px) rotate(-8deg)", opacity: 1, offset: 0.75 }, { transform: "translateY(-4px) rotate(-12deg)", opacity: 1, offset: 0.88 }, { transform: "rotate(-10deg)", opacity: 1 }], { duration: 650, easing: "cubic-bezier(.5,0,.6,1)" });
      if (over) return;
      const r = av.getBoundingClientRect();
      burst(r.left + r.width / 2, r.top + 10, { count: 46, speed: 7, size: 0.8, spread: Math.PI * 1.3, life: 1600 });
      await A(hi, [{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none" }], { duration: 400, easing: "cubic-bezier(.2,.8,.2,1)" });
      await sleep(750);
      finish(false);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div ref={ov} className="mm-welcome" role="status" aria-live="polite">
      <div className="mm-welcome-av" aria-hidden="true">
        {initials}
        <div className="mm-welcome-cap"><LogoMark size={96} /></div>
      </div>
      <div className="mm-welcome-hi">{first ? `You're in, ${first}` : "You're in"}</div>
    </div>
  );
}
