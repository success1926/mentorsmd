"use client";

import { useEffect, useState } from "react";
import { money } from "@/lib/format";

// The picture of the gift beside the form: it follows the amount and note
// typed there (GiftForm sends them with this event). Decoration only.
export const GIFT_PREVIEW = "mmd-gift-preview";

export function GiftCard({ cents }: { cents: number }) {
  const [v, setV] = useState({ cents, note: "" });
  useEffect(() => {
    const on = (e: Event) => setV((e as CustomEvent).detail);
    window.addEventListener(GIFT_PREVIEW, on);
    return () => window.removeEventListener(GIFT_PREVIEW, on);
  }, []);
  return (
    <div className="gift-card paint-rose" aria-hidden="true">
      <span className="logo">MentorsMD</span>
      <b>{v.cents ? money(v.cents) : "Credit"}</b>
      <span className="gift-card-note">{v.note.trim() || "Your note to them shows here."}</span>
    </div>
  );
}
