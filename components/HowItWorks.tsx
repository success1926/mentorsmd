"use client";

import { photoSet } from "@/lib/photo";
import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { safeHref } from "@/lib/siteContent";
import { focusPosition, stripFocus } from "@/lib/imageFocus";
import { momentOn } from "@/lib/moments";
import { PauseButton } from "@/components/PauseButton";

// Homepage "How it works" (Dec 2026 redesign): rows on the left that open
// one after another on their own with a thin progress line, and a slideshow
// of the phone app on the right (its neighbours peek in at the sides). Each
// row's text and link are edited in Admin -> Website -> Homepage; a row with
// its own photo shows that instead of the phones. The rows stop advancing
// with the pause button, while the keyboard is in the list, off screen, for
// "reduce motion", and when moment 8 is off (lib/moments.ts). Hovering never
// stops it.

export type HowItem = { title: string; body?: string; cta?: string; href?: string; tag?: string; screen?: string; photo?: string };

const VIEWS = 12; // public/images/home/app-0.webp ... app-11.webp
const ROW_MS = 5600;

export function HowItWorks({ items, footer }: { items: HowItem[]; footer?: React.ReactNode }) {
  const n = items.length;
  const [row, setRow] = useState(0);
  const [view, setView] = useState(0);
  const [paused, setPaused] = useState(false);
  const [auto, setAuto] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const rows = useRef<HTMLDivElement>(null);
  const clock = useRef(0); // how far into the open row, in ms
  const rowNow = useRef(0);
  const id = useId();

  const firstView = (i: number) => Math.floor((i * VIEWS) / n);

  function open(i: number) {
    clock.current = 0;
    rowNow.current = i;
    setRow(i);
    setView(firstView(i));
  }

  useEffect(() => setAuto(momentOn("howItWorks")), []);

  useEffect(() => {
    const el = box.current;
    if (!el || n < 1) return;
    if (!auto || paused) return;
    let seen = !("IntersectionObserver" in window);
    let raf = 0;
    let last = performance.now();
    const io = "IntersectionObserver" in window ? new IntersectionObserver((es) => (seen = es.some((e) => e.isIntersecting)), { threshold: 0.15 }) : null;
    io?.observe(el);
    const tick = (now: number) => {
      const d = Math.min(now - last, 60);
      last = now;
      const keyboardIn = !!rows.current?.querySelector(":focus-visible");
      if (seen && !keyboardIn) {
        clock.current += d;
        if (clock.current >= ROW_MS) {
          const next = (rowNow.current + 1) % n;
          clock.current = 0;
          rowNow.current = next;
          setRow(next);
        }
        const p = clock.current / ROW_MS;
        rows.current?.children[rowNow.current]?.setAttribute("style", `--p:${p.toFixed(3)}`);
        setView(Math.floor(((rowNow.current + p) * VIEWS) / n) % VIEWS);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      io?.disconnect();
    };
  }, [auto, paused, n]);

  if (!n) return null;
  const photo = items[row]?.photo;
  return (
    <div ref={box} className="how">
      <div>
        <div ref={rows} className={`how-rows${auto ? " is-auto" : ""}`}>
          {items.map((it, i) => {
            const on = i === row;
            return (
              <div key={i} className={`how-row${on ? " is-on" : ""}`}>
                <h3>
                  <button type="button" aria-expanded={on} aria-controls={`${id}-${i}`} onClick={() => open(i)}>
                    {it.title}
                  </button>
                </h3>
                <div id={`${id}-${i}`} className="how-in">
                  <div>
                    {it.body && <p>{it.body}</p>}
                    {it.cta && it.href && (
                      <Link href={safeHref(it.href)} className="link">
                        {it.cta}
                      </Link>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        {footer && <div className="how-footer">{footer}</div>}
      </div>
      <div className="paint-frame paint-lav how-frame">
        <div aria-hidden="true">
          {photo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img className="how-photo" {...photoSet(stripFocus(photo), "(max-width: 760px) 100vw, 640px")} alt="" loading="lazy" decoding="async" style={{ objectPosition: focusPosition(photo) }} />
          ) : (
            <>
              {Array.from({ length: VIEWS }, (_, k) => {
                let d = k - view;
                if (d > VIEWS / 2) d -= VIEWS;
                if (d < -VIEWS / 2) d += VIEWS;
                const cls = d === 0 ? "is-on" : Math.abs(d) === 1 ? "is-near" : "";
                return (
                  <div key={k} className={`phone ${cls}`} style={{ ["--d" as string]: d }} onClick={() => open(Math.min(n - 1, Math.floor((k * n) / VIEWS)))}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={`/images/home/app-${k}.webp`} alt="" width={700} height={1442} loading="lazy" decoding="async" />
                  </div>
                );
              })}
              <div className="phone-dots">{Array.from({ length: VIEWS }, (_, k) => <i key={k} className={k === view ? "is-on" : undefined} />)}</div>
            </>
          )}
        </div>
        {auto && <PauseButton paused={paused} onToggle={() => setPaused((p) => !p)} what="the app slideshow" />}
      </div>
    </div>
  );
}
