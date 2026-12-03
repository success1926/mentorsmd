"use client";

import { photoSrc } from "@/lib/photo";
import { useEffect, useRef } from "react";
import { LogoMark } from "@/components/TopNav";

// Moment 18 (lib/moments.ts): each time the homepage is opened or reloaded, mentor circles drift in around the logo,
// lines link them to it, "Find the mentor who just got in" appears, then the circles spread out and fade to show the homepage.
// The overlay is in the page's HTML but hidden unless the <head> script put "mm-intro" on <html> (homepage, not the editor preview, not a
// bot, not reduced motion), so it covers the page from the first frame. If this script never runs, app/moments.css hides the overlay after a few seconds anyway.

type Person = { id: string; name: string; photoUrl?: string | null };
const TINTS = ["#E4EEFF", "#FCE4EC", "#F1EDFF", "#DDF3E6", "#FFF1D6", "#DDD5FF"];
const initials = (n: string) => n.split(" ").map((w) => w[0]).join("").slice(0, 2).toUpperCase();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// At least 6 circles: with fewer listed mentors the rest are plain colored circles (no made-up people).
export function FirstVisitIntro({ mentors }: { mentors: Person[] }) {
  const ov = useRef<HTMLDivElement>(null);
  const started = useRef(false);
  const people: Person[] = mentors.slice(0, 9);
  for (let i = people.length; i < 6; i++) people.push({ id: `blank-${i}`, name: "" });

  // Runs once (a ref, so React's development double-run doesn't cancel it halfway).
  useEffect(() => {
    const html = document.documentElement, el = ov.current;
    if (started.current || !el || !html.classList.contains("mm-intro")) return;
    started.current = true;
    let over = false;
    const anims: Animation[] = [];
    const A = (t: Element, k: Keyframe[], o: KeyframeAnimationOptions) => { const a = t.animate(k, { fill: "both", ...o }); anims.push(a); return a.finished.catch(() => {}); };

    // The end: keep the overlay showing while it fades, and let the hero start rising under it.
    const finish = async (fast: boolean) => {
      if (over) return;
      over = true;
      window.removeEventListener("pointerdown", skip);
      window.removeEventListener("keydown", skip);
      el.style.display = "flex";
      html.classList.remove("mm-intro");
      if (fast) anims.forEach((a) => a.cancel());
      await A(el, [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "scale(1.06)" }], { duration: fast ? 220 : 650, easing: "ease-out" });
      el.style.display = "none";
    };
    const skip = () => finish(true);
    // Never block the page for long, even where the browser runs animations slowly or not at all.
    setTimeout(() => { finish(true); setTimeout(() => { el.style.display = "none"; }, 400); }, 5000);
    window.addEventListener("pointerdown", skip, { once: true });
    window.addEventListener("keydown", skip, { once: true });

    (async () => {
      const bubs = [...el.querySelectorAll<HTMLElement>(".mm-iv-bub")], lines = [...el.querySelectorAll<SVGLineElement>("line")];
      const logo = el.querySelector(".mm-iv-logo")!, words = el.querySelector(".mm-iv-line")!;
      const rx = Math.min(innerWidth * 0.36, 300), ry = Math.min(innerHeight * 0.3, 200);
      const pos = bubs.map((_, i) => { const a = (i / bubs.length) * Math.PI * 2 - Math.PI / 2; return [Math.cos(a) * rx, Math.sin(a) * ry]; });
      lines.forEach((l, i) => { l.setAttribute("x2", String(pos[i][0])); l.setAttribute("y2", String(pos[i][1])); });
      A(logo, [{ transform: "scale(.6)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 500, easing: "cubic-bezier(.2,1.2,.4,1)" });
      await Promise.all(bubs.map((b, i) => { const [x, y] = pos[i]; return A(b, [{ transform: `translate(${x * 2.6}px,${y * 2.6}px) scale(.6)`, opacity: 0 }, { transform: `translate(${x}px,${y}px)`, opacity: 1 }], { duration: 750, delay: i * 55, easing: "cubic-bezier(.2,1.2,.4,1)" }); }));
      if (over) return;
      lines.forEach((l, i) => A(l, [{ strokeDashoffset: 400 }, { strokeDashoffset: 0 }], { duration: 400, delay: i * 40, easing: "ease-out" }));
      await A(words, [{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], { duration: 450, delay: 200, easing: "cubic-bezier(.2,.8,.2,1)" });
      await sleep(450);
      if (over) return;
      bubs.forEach((b, i) => { const [x, y] = pos[i]; A(b, [{ transform: `translate(${x}px,${y}px)`, opacity: 1 }, { transform: `translate(${x * 3}px,${y * 3}px) scale(1.4)`, opacity: 0 }], { duration: 600, easing: "cubic-bezier(.6,0,.4,1)" }); });
      await sleep(120);
      finish(false);
    })();

  }, []);

  return (
    <div ref={ov} className="mm-intro-ov" aria-hidden="true">
      <svg className="mm-iv-links" width="1" height="1">
        {people.map((p) => <line key={p.id} x1="0" y1="0" x2="0" y2="0" stroke="#CFC4FF" strokeWidth="2" strokeDasharray="400" strokeDashoffset="400" />)}
      </svg>
      {people.map((p, i) => (
        <div key={p.id} className="mm-iv-bub" style={{ background: TINTS[i % TINTS.length] }}>
          {!p.name ? null : p.photoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={photoSrc(p.photoUrl, 128)} alt="" width={64} height={64} decoding="async" />
          ) : (
            initials(p.name)
          )}
        </div>
      ))}
      <div className="mm-iv-logo"><LogoMark size={96} /></div>
      <div className="mm-iv-line">Find the mentor who just got in</div>
    </div>
  );
}
