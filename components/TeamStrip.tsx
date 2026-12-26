"use client";

import { photoSet } from "@/lib/photo";
import { useEffect, useRef, useState } from "react";
import type { SeniorPerson } from "@/components/SeniorPeople";

// Homepage, dark half: the senior team as wide painted cards in a row you
// scroll sideways, with a tab per person underneath.
const PAINT = ["blue", "plum", "rose"];

export function TeamStrip({ people }: { people: SeniorPerson[] }) {
  const strip = useRef<HTMLDivElement>(null);
  const [on, setOn] = useState(0);

  useEffect(() => {
    const el = strip.current;
    if (!el) return;
    const onScroll = () => {
      const cards = el.children;
      if (cards.length < 2) return;
      const step = (cards[1] as HTMLElement).offsetLeft - (cards[0] as HTMLElement).offsetLeft;
      let i = Math.round(el.scrollLeft / step);
      if (el.scrollLeft > el.scrollWidth - el.clientWidth - 4 && el.scrollLeft > 0) i = cards.length - 1;
      setOn(i);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, []);

  function show(i: number) {
    const el = strip.current;
    if (!el) return;
    const card = el.children[i] as HTMLElement;
    const first = el.children[0] as HTMLElement;
    el.scrollTo({ left: card.offsetLeft - first.offsetLeft, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    setOn(i);
  }

  if (!people.length) return null;
  return (
    <>
      <div ref={strip} className="team-strip" role="region" aria-label="Senior team" tabIndex={0}>
        {people.map((p, i) => (
          <article key={i} className={`team-card paint-${PAINT[i % PAINT.length]}`}>
            {p.photo && (
              // eslint-disable-next-line @next/next/no-img-element
              <img {...photoSet(p.photo, "320px")} alt={p.name} loading="lazy" decoding="async" style={{ objectPosition: p.photoPosition }} />
            )}
            <div>
              {p.creds && <h3>{p.creds}</h3>}
              <b>{p.name}</b>
              {p.title && <p>{p.title}</p>}
            </div>
          </article>
        ))}
      </div>
      {people.length > 1 && (
        <div className="wrap team-tabs" style={{ gridTemplateColumns: `repeat(${people.length}, minmax(0, 1fr))` }}>
          {people.map((p, i) => (
            <button key={i} type="button" aria-pressed={on === i} onClick={() => show(i)}>{p.name}</button>
          ))}
        </div>
      )}
    </>
  );
}
