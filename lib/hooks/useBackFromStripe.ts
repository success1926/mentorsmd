"use client";

import { useEffect, useRef } from "react";

// Going to Stripe leaves the button switched off. Pressing Back can bring the
// page back exactly as it was left (Safari does this most), so switch it on again.
export function useBackFromStripe(reset: () => void) {
  const latest = useRef(reset);
  latest.current = reset;
  useEffect(() => {
    const show = (e: PageTransitionEvent) => { if (e.persisted) latest.current(); };
    window.addEventListener("pageshow", show);
    return () => window.removeEventListener("pageshow", show);
  }, []);
}
