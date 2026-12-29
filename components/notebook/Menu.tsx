"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";

// A small menu under a button (New, File, Add a Draft). Closes on a click outside, on Esc, and when something is picked.
export default function Menu({ label, className = "btn btn-sm", right = false, name, children }: { label: ReactNode; className?: string; right?: boolean; name?: string; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const out = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); setOpen(false); btn.current?.focus(); } };
    document.addEventListener("pointerdown", out, true);
    document.addEventListener("keydown", esc, true);
    return () => { document.removeEventListener("pointerdown", out, true); document.removeEventListener("keydown", esc, true); };
  }, [open]);
  return (
    <div className="nb-menu" ref={box}>
      <button ref={btn} type="button" className={className} aria-expanded={open} aria-label={name} onClick={() => setOpen(!open)}>{label}</button>
      {open && <div className={`nb-pop${right ? " right" : ""}`}>{children(() => setOpen(false))}</div>}
    </div>
  );
}
