"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { momentOn } from "@/lib/moments";

// Public website motion (Nov 30, 2026): moments 15 (scroll reveal) and 16 (page fade) in lib/moments.ts.
// Looks live in app/moments.css. Nothing is hidden until this runs, only things that start below the screen are
// ever hidden, and anything still hidden after 8 seconds is shown anyway, so no content can get stuck invisible.

// The student, mentor and admin areas have their own page fade (moment 12) and no reveals.
const AREAS = ["/dashboard", "/orders", "/messages", "/calendar", "/credit", "/receipts", "/account", "/admin", "/gigs", "/calls", "/writing", "/two-step"];
const inArea = (p: string) => AREAS.some((a) => p === a || p.startsWith(a + "/"));

// What fades up: section headings and bodies, cards in grids, the school strips and a few one-off blocks.
// Lists that already have their own moment (How it works lines, the reviews wall) are left alone.
const REVEAL = [
  ".site-main .section-head-block",
  ".site-main .home-section .section-body",
  ".site-main .grid-3 > *",
  ".site-main .grid-2 > *",
  ".site-main .grid-4 > *",
  ".site-main .marquee",
  ".site-main .paths > *",
  ".site-main .press-card",
  ".site-main .person > *",
  ".site-main .rule-rows > *",
  ".site-main .step-grid > *",
].join(",");

export function PublicMotion() {
  const pathname = usePathname() || "/";
  const prev = useRef<string | null>(null);

  // 16. Page fade between public pages.
  useEffect(() => {
    const was = prev.current;
    prev.current = pathname;
    if (was === null || was === pathname) return;
    if (inArea(was) && inArea(pathname)) return;
    if (!momentOn("publicPageFade")) return;
    const main = document.querySelector<HTMLElement>(".site-main");
    main?.animate?.([{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none" }], { duration: 360, easing: "cubic-bezier(.2,.8,.2,1)" });
  }, [pathname]);

  // 15. Scroll reveal.
  useEffect(() => {
    if (inArea(pathname) || !momentOn("scrollReveal") || !("IntersectionObserver" in window)) return;
    let io: IntersectionObserver | undefined;
    let safety: ReturnType<typeof setTimeout> | undefined;
    // A moment after the new page is on screen (a timer, not an animation frame, so background tabs still run it).
    const start = setTimeout(() => {
      const fold = window.innerHeight * 0.92;
      const found = Array.from(document.querySelectorAll<HTMLElement>(REVEAL));
      // A grid whose cards fade up one by one doesn't also fade as a whole.
      const els = found.filter((el) => !found.some((o) => o !== el && el.contains(o)) && el.getBoundingClientRect().top > fold);
      if (!els.length) return;
      io = new IntersectionObserver(
        (entries) => {
          for (const e of entries) {
            if (!e.isIntersecting) continue;
            e.target.classList.add("mm-rv-in");
            io?.unobserve(e.target);
          }
        },
        { threshold: 0.12, rootMargin: "0px 0px -6% 0px" }
      );
      els.forEach((el) => {
        // Cards side by side come in one after another.
        const sibs = el.parentElement ? Array.from(el.parentElement.children).filter((c) => els.includes(c as HTMLElement)) : [];
        el.style.setProperty("--rv-d", `${(Math.max(0, sibs.indexOf(el)) % 4) * 90}ms`);
        el.classList.add("mm-rv");
        io!.observe(el);
      });
      safety = setTimeout(() => els.forEach((el) => el.classList.add("mm-rv-in")), 8000);
    }, 30);
    return () => {
      clearTimeout(start);
      io?.disconnect();
      clearTimeout(safety);
      document.querySelectorAll(".mm-rv").forEach((el) => el.classList.remove("mm-rv", "mm-rv-in"));
    };
  }, [pathname]);

  return null;
}
