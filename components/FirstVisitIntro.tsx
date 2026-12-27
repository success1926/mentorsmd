"use client";

import { useEffect, useRef } from "react";

// Moment 18 (lib/moments.ts): each time the homepage is opened or reloaded, the cap logo draws itself, the page's own
// headline comes into focus under it one word at a time, its underline draws, it rests a moment, and then the cap
// shrinks into the logo and the headline into its place as the homepage appears around them. About 5.5 seconds.
//
// The overlay is in the page's HTML but hidden unless the <head> script put "mm-intro" on <html> (homepage, not the
// editor preview, not a bot, not reduced motion), so it covers the page from the first frame. The cap is drawn by CSS
// alone (app/moments.css), so it starts before this script has loaded; this script adds the headline and the landing.
// If this script never runs, app/moments.css hides the overlay by itself.

const IO = "cubic-bezier(.65,0,.35,1)", OUT = "cubic-bezier(.33,1,.68,1)";
// Milliseconds from the first frame. The cap's own times are in app/moments.css.
const LIFT = 1180, WORDS = 1400, WORD_GAP = 200, WORD = 745, LINE = 700, REST = 750, LAND = 1160, SETTLE = 1650;

export function FirstVisitIntro() {
  const ov = useRef<HTMLDivElement>(null);
  const started = useRef(false);

  // Runs once (a ref, so React's development double-run doesn't cancel it halfway).
  useEffect(() => {
    const html = document.documentElement, el = ov.current;
    if (started.current || !el || !html.classList.contains("mm-intro")) return;
    started.current = true;
    const bg = el.querySelector<HTMLElement>(".mm-iv-bg")!, cap = el.querySelector<HTMLElement>(".mm-iv-cap")!;
    const real = document.querySelector<HTMLElement>(".home-hero h1");
    const mark = document.querySelector<SVGElement>("header.nav .logo-mark");
    let over = false, landing = false;
    const anims: Animation[] = [], timers: ReturnType<typeof setTimeout>[] = [];
    const A = (t: Element, k: Keyframe[], o: KeyframeAnimationOptions) => { const a = t.animate(k, { fill: "both", ...o }); anims.push(a); return a; };

    // The end, whichever way it came: nothing on the page stays changed.
    const done = () => {
      over = true;
      window.removeEventListener("pointerdown", skip);
      window.removeEventListener("keydown", skip);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", skip);
      timers.forEach(clearTimeout);
      html.classList.remove("mm-intro", "mm-intro-js", "mm-intro-land");
      el.style.display = "none";
      anims.forEach((a) => a.cancel());
    };
    // A click, tap or key press: the page shows at once.
    const skip = () => {
      if (over) return;
      over = true;
      el.style.display = "flex";
      html.classList.replace("mm-intro", "mm-intro-land");
      // Anything on the page itself that was waiting shows now, under the fading cover.
      anims.forEach((a) => { const t = (a.effect as KeyframeEffect | null)?.target; if (t && !el.contains(t)) a.cancel(); });
      el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, easing: "ease-out", fill: "both" });
      setTimeout(done, 230);
    };
    // Scrolling while things are landing would leave them behind.
    const onScroll = () => { if (landing) skip(); };

    // How long the cap has been drawing already (it starts with the first frame, before this script).
    const cover = el.getAnimations().find((a) => (a as CSSAnimation).animationName === "mmIntroSafety");
    const gone = Number(cover?.currentTime ?? 0);
    if (gone > 4000) return done(); // the page was very slow: don't make anyone wait longer
    html.classList.add("mm-intro-js"); // the CSS safety net is off from here; the timer below takes over
    window.addEventListener("pointerdown", skip);
    window.addEventListener("keydown", skip);
    window.addEventListener("resize", skip);
    window.addEventListener("scroll", onScroll, { passive: true });
    // Never block the page for long, even where the browser runs animations slowly or not at all.
    timers.push(setTimeout(skip, 9000));

    const began = performance.now();
    (async () => {
      // The headline needs its own font, or it would change shape halfway.
      await Promise.race([document.fonts?.ready, new Promise((r) => setTimeout(r, 1200))]);
      if (over) return;
      const W = innerWidth, H = innerHeight;
      const at0 = cap.getBoundingClientRect(), z = at0.width, capTop = at0.top;

      // A copy of the page's own headline, so it always says what the page says (Admin -> Website).
      const title = document.createElement("div");
      title.className = "mm-iv-title";
      const words: HTMLElement[] = [];
      let underline: SVGElement | null = null;
      if (real) {
        const cs = getComputedStyle(real);
        for (const p of ["fontFamily", "fontSize", "fontWeight", "letterSpacing", "lineHeight", "color", "textWrap", "overflowWrap"] as const) (title.style as any)[p] = (cs as any)[p];
        title.style.width = `${real.getBoundingClientRect().width}px`;
        title.append(...[...real.childNodes].map((n) => n.cloneNode(true)));
        const from = real.querySelector(".underlined"), to = title.querySelector<HTMLElement>(".underlined");
        if (from && to) to.style.display = getComputedStyle(from).display;
        underline = title.querySelector("svg");
        if (to) {
          // One box for its words: a table would drop the spaces between them.
          const inner = document.createElement("span");
          inner.append(...[...to.childNodes].filter((n) => n !== underline));
          to.prepend(inner);
        }
        const walk = document.createTreeWalker(title, NodeFilter.SHOW_TEXT), texts: Text[] = [];
        while (walk.nextNode()) texts.push(walk.currentNode as Text);
        for (const t of texts) t.replaceWith(...(t.data.match(/\s+|\S+/g) || []).map((s) => {
          if (/^\s/.test(s)) return document.createTextNode(s);
          const w = document.createElement("span");
          w.className = "mm-iv-word";
          w.textContent = s;
          words.push(w);
          return w;
        }));
        el.append(title);
      }

      // Lines, centered under each other while the headline is in the middle. The underlined words move as one.
      const pieces = [...new Set(words.map((w) => w.closest<HTMLElement>(".underlined") || w))];
      const box = title.getBoundingClientRect();
      const rects = pieces.map((p) => p.getBoundingClientRect());
      const lines: { top: number; left: number; right: number; bottom: number; of: number[] }[] = [];
      rects.forEach((r, i) => {
        const l = lines.find((x) => Math.abs(x.top - r.top) < r.height / 2);
        if (!l) lines.push({ top: r.top, left: r.left, right: r.right, bottom: r.bottom, of: [i] });
        else { l.right = Math.max(l.right, r.right); l.left = Math.min(l.left, r.left); l.of.push(i); }
      });
      const wide = Math.max(1, ...lines.map((l) => l.right - box.left)), tall = lines.length ? Math.max(...lines.map((l) => l.bottom)) - box.top : 0;
      const k = Math.min(1.35, (W - 32) / wide, (H * 0.5) / (tall || 1));
      const shift = pieces.map((_, i) => { const l = lines.find((x) => x.of.includes(i))!; return (wide - (l.right - box.left)) / 2; });

      // Cap and headline, centered together (the drawing fills the middle 72% of the cap's square).
      const gap = Math.min(34, H * 0.04), all = z * 0.72 + gap + tall * k;
      const top = Math.max(8, (H - all) * 0.46), capY = top - z * 0.1 - capTop;
      const tx = (W - wide * k) / 2, ty = top + z * 0.72 + gap;
      title.style.transform = `translate(${tx}px,${ty}px) scale(${k})`;

      // Late (a slow phone)? Everything after the cap simply starts later.
      const now = gone + (performance.now() - began);
      const at = (ms: number) => Math.max(0, ms - now);
      const lift = at(LIFT), first = words.length ? Math.max(lift + 220, at(WORDS)) : lift;
      A(cap, [{ transform: "translate(-50%,-50%)" }, { transform: `translate(-50%,-50%) translateY(${capY}px)` }], { duration: 840, delay: lift, easing: IO });
      const gapMs = Math.min(WORD_GAP, 1000 / Math.max(1, words.length)); // a long headline still takes about as long
      words.forEach((w, i) => A(w, [{ opacity: 0, filter: "blur(12px)", transform: "translateY(14px)" }, { opacity: 1, filter: "blur(0px)", transform: "none" }], { duration: WORD, delay: first + i * gapMs, easing: OUT }));
      pieces.forEach((p, i) => { p.style.translate = `${shift[i]}px 0`; });
      const read = first + Math.max(0, words.length - 1) * gapMs + WORD;
      const lineAt = Math.max(first, read - 460);
      if (underline) A(underline, [{ clipPath: "inset(-20px 104% -20px -4px)" }, { clipPath: "inset(-20px -4px -20px -4px)" }], { duration: LINE, delay: lineAt, easing: IO });

      timers.push(setTimeout(() => {
        if (over) return;
        // Unlock the page first (its scrollbar comes back), then measure where everything really goes.
        el.style.display = "flex";
        html.classList.replace("mm-intro", "mm-intro-land");
        const h = real?.getBoundingClientRect(), m = mark?.getBoundingClientRect();
        const seen = h && m && m.width > 0 && h.top >= 0 && h.top < H && m.top >= 0 && m.bottom < H && Math.abs(h.width - box.width) < 40;
        const o = { duration: LAND, easing: IO };
        A(bg, [{ opacity: 1 }, { opacity: 0 }], { duration: 930, easing: "ease-in-out" });
        if (!seen) {
          // Reloaded partway down the page, say: nothing to land on, so it fades.
          A(title, [{ opacity: 1 }, { opacity: 0 }], { duration: 600, easing: "ease-out" });
          A(cap, [{ opacity: 1 }, { opacity: 0 }], { duration: 600, easing: "ease-out" });
          timers.push(setTimeout(done, 950));
          return;
        }
        requestAnimationFrame(() => { landing = true; });
        const wordmark = mark!.nextElementSibling;
        // The page's own logo and headline wait until the moving ones arrive.
        A(real!, [{ opacity: 0 }, { opacity: 0 }], { duration: SETTLE });
        A(mark!, [{ opacity: 0 }, { opacity: 0 }], { duration: SETTLE });
        if (wordmark) A(wordmark, [{ opacity: 0 }, { opacity: 1 }], { duration: 460, delay: 850, easing: OUT });
        // The words and search box come in once the headline has passed.
        document.querySelectorAll(".home-hero .page-top > div:first-child > .eyebrow, .home-hero .hero-r > *").forEach((e, i) => A(e, [{ opacity: 0 }, { opacity: 1 }], { duration: 600, delay: 780 + Math.min(i, 4) * 60, easing: OUT }));
        // So does the photo, which the headline crosses on big screens.
        document.querySelectorAll(".home-hero .page-top ~ *").forEach((e) => A(e, [{ opacity: 0 }, { opacity: 1 }], { duration: 700, delay: 560, easing: OUT }));
        A(cap, [{ transform: `translate(-50%,-50%) translateY(${capY}px)` }, { transform: `translate(-50%,-50%) translate(${m!.left + m!.width / 2 - W / 2}px,${m!.top + m!.height / 2 - capTop - z / 2}px) scale(${m!.width / z})` }], o);
        A(title, [{ transform: title.style.transform }, { transform: `translate(${h!.left}px,${h!.top}px) scale(1)` }], o);
        pieces.forEach((p, i) => A(p, [{ translate: `${shift[i]}px 0` }, { translate: "0px 0" }], o));
        timers.push(setTimeout(done, SETTLE));
      }, Math.max(read, lineAt + LINE) + REST));
    })();
  }, []);

  return (
    <div ref={ov} className="mm-intro-ov" aria-hidden="true">
      <div className="mm-iv-bg" />
      {/* The logo (LogoMark in components/TopNav.tsx), in pieces so it can be drawn. */}
      <svg className="mm-iv-cap" viewBox="0 0 64 64" fill="none" strokeLinejoin="round" strokeLinecap="round">
        <path className="mm-iv-fill" style={{ animationDelay: ".9s" }} d="M17 28v10c0 8 30 8 30 0V28l-15 7z" fill="#5536D6" />
        <path className="mm-iv-fill" style={{ animationDelay: ".74s" }} d="M32 7l28 14-28 14L4 21z" fill="#2B1F6B" />
        <path className="mm-iv-edge" style={{ animationDelay: ".34s, 1.4s" }} pathLength={1} d="M17 28v10c0 8 30 8 30 0V28" stroke="#5536D6" strokeWidth={1.1} />
        <path className="mm-iv-edge" style={{ animationDelay: "0s, 1.4s" }} pathLength={1} d="M4 21L32 7l28 14-28 14z" stroke="#2B1F6B" strokeWidth={1.1} />
        <circle className="mm-iv-pop" style={{ animationDelay: ".95s", transformOrigin: "32px 21px" }} cx="32" cy="21" r="2.6" fill="#F07FA6" />
        <path className="mm-iv-cord" style={{ animationDelay: ".99s" }} pathLength={1} d="M32 21l21 4.5" stroke="#F07FA6" strokeWidth={2.8} />
        <g className="mm-iv-swing">
          <path className="mm-iv-cord" style={{ animationDelay: "1.2s" }} pathLength={1} d="M53 25.5V40" stroke="#F07FA6" strokeWidth={2.8} />
          <g className="mm-iv-pop" style={{ animationDelay: "1.4s", transformOrigin: "53px 46px" }}>
            <circle cx="53" cy="46" r="5.5" fill="#F07FA6" />
            <circle cx="53" cy="46" r="2.2" fill="#fff" />
          </g>
        </g>
      </svg>
    </div>
  );
}
