"use client";

import { photoSet } from "@/lib/photo";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { safeHref } from "@/lib/siteContent";
import { focusPosition, stripFocus } from "@/lib/imageFocus";

// Homepage: one painted path card (text on the paint, the photo rising from
// the bottom corner with a note on it). Edited in Admin -> Website.
export type PathItem = { title: string; body: string; photo: string; button: string; href: string; tag: string; points: string[] };
const PAINT = ["plum", "rose", "blue"];

export function PathCard({ p, i, wide }: { p: PathItem; i: number; wide: boolean }) {
  return (
    <article className={`path-card paint-${PAINT[i % PAINT.length]}${wide ? " is-wide" : ""}`}>
      <div className="path-text">
        <h3>{p.title}</h3>
        {p.body && <p>{p.body}</p>}
        {p.button && <Link href={safeHref(p.href)} className="btn btn-ghost-line">{p.button.replace(/\s*→$/, "")}</Link>}
      </div>
      {p.photo && (
        <div className="path-pic">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img {...photoSet(stripFocus(p.photo), "(max-width: 760px) 100vw, 420px")} alt="" loading="lazy" decoding="async" style={{ objectPosition: focusPosition(p.photo) }} />
          {p.points.length > 1 ? <Ticks points={p.points} /> : p.points.length === 1 || p.tag ? (
            <div className="path-note">
              {p.tag && <span className="eyebrow">{p.tag}</span>}
              {p.points[0]}
            </div>
          ) : null}
        </div>
      )}
    </article>
  );
}

// The list ticks itself off once when it comes into view, and stays ticked.
function Ticks({ points }: { points: string[] }) {
  const ref = useRef<HTMLUListElement>(null);
  const [done, setDone] = useState(points.length);
  useEffect(() => {
    const el = ref.current;
    if (!el || !("IntersectionObserver" in window) || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (el.getBoundingClientRect().top < window.innerHeight) return;
    const timers: ReturnType<typeof setTimeout>[] = [];
    setDone(0);
    const io = new IntersectionObserver(
      (es) => {
        if (!es.some((e) => e.isIntersecting)) return;
        io.disconnect();
        points.forEach((_, i) => timers.push(setTimeout(() => setDone(i + 1), 500 + i * 700)));
      },
      { threshold: 0.4 },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      timers.forEach(clearTimeout);
    };
  }, [points]);
  return (
    <ul ref={ref} className="path-note path-ticks">
      {points.map((t, i) => (
        <li key={i} className={i < done ? "is-done" : undefined}>
          <i aria-hidden="true" />
          {t}
        </li>
      ))}
    </ul>
  );
}
