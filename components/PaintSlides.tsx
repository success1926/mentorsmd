"use client";

import { photoSet } from "@/lib/photo";
import { useEffect, useRef, useState } from "react";
import { PauseButton } from "@/components/PauseButton";
import { focusPosition, stripFocus } from "@/lib/imageFocus";

// The homepage's painted panel: the photos fade from one to the next. Off
// screen, paused, or for "reduce motion", it stays on the photo showing.
// Each photo is only loaded shortly before its turn.
const SHOW_MS = 5000;

export function PaintSlides({ photos }: { photos: { src: string; alt: string }[] }) {
  const [at, setAt] = useState(0);
  const [loaded, setLoaded] = useState(1); // how many photos are on the page so far
  const [auto, setAuto] = useState(false);
  const [paused, setPaused] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const n = photos.length;

  useEffect(() => {
    if (n < 2 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    setAuto(true);
    // The next photo, once the page itself has finished loading.
    const more = () => setLoaded((l) => Math.max(l, 2));
    if (document.readyState === "complete") more();
    else window.addEventListener("load", more, { once: true });
    return () => window.removeEventListener("load", more);
  }, [n]);

  useEffect(() => {
    if (!auto || paused) return;
    let seen = !("IntersectionObserver" in window);
    const io = seen ? null : new IntersectionObserver((es) => (seen = es.some((e) => e.isIntersecting)), { threshold: 0.15 });
    if (box.current) io?.observe(box.current);
    const t = setInterval(() => {
      if (!seen || document.hidden) return;
      const next = (at + 1) % n;
      const img = box.current?.querySelectorAll("img")[next];
      // Never fades to a photo that isn't ready.
      if (!img || !img.complete || !img.naturalWidth) return;
      setAt(next);
      setLoaded((l) => Math.min(n, Math.max(l, next + 2)));
    }, SHOW_MS);
    return () => {
      clearInterval(t);
      io?.disconnect();
    };
  }, [auto, paused, at, n]);

  if (!n) return null;
  return (
    <div ref={box} className="paint-frame paint-lav paint-picture">
      <div className="paint-slides">
        {photos.slice(0, loaded).map((p, i) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={p.src} className={i === at ? "is-on" : ""} {...photoSet(stripFocus(p.src), "(max-width: 900px) 92vw, 1000px")} alt={p.alt} aria-hidden={i !== at} style={{ objectPosition: focusPosition(p.src) }} {...(i === 0 ? { fetchPriority: "high" as const } : {})} decoding="async" />
        ))}
      </div>
      {auto && <PauseButton paused={paused} onToggle={() => setPaused(!paused)} what="photos" />}
    </div>
  );
}
