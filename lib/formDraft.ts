"use client";

import { useEffect, useRef } from "react";

// Keeps a half-filled form through a refresh or a trip to another page and
// back. Only in this browser tab; gone when the tab closes, after two hours,
// when it's sent, or on logging out.
const PREFIX = "mmd-draft-";
const KEEP_MS = 2 * 3600_000;

export function clearDraft(key: string) {
  try { sessionStorage.removeItem(PREFIX + key); } catch { /* storage off */ }
}

// Is anything still kept under a key that starts with this?
export function hasDraft(start: string) {
  try {
    return Object.keys(sessionStorage).some((k) => k.startsWith(PREFIX + start) && Date.now() - JSON.parse(sessionStorage.getItem(k) || "null")?.at < KEEP_MS);
  } catch { return false; }
}

export function clearAllDrafts() {
  try {
    for (const k of Object.keys(sessionStorage)) if (k.startsWith(PREFIX)) sessionStorage.removeItem(k);
  } catch { /* storage off */ }
}

export function useFormDraft<T>(key: string, value: T, restore: (saved: T) => void, isEmpty: (v: T) => boolean) {
  const ready = useRef(false);
  useEffect(() => {
    try {
      const raw = JSON.parse(sessionStorage.getItem(PREFIX + key) || "null");
      if (raw && Date.now() - raw.at < KEEP_MS) restore(raw.v);
    } catch { /* storage off or unreadable */ }
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const text = JSON.stringify(value);
  useEffect(() => {
    // The first run is the empty form, before anything was put back.
    if (!ready.current) { ready.current = true; return; }
    if (isEmpty(value)) return clearDraft(key);
    try { sessionStorage.setItem(PREFIX + key, JSON.stringify({ at: Date.now(), v: value })); } catch { /* storage off */ }
  }, [key, text]); // eslint-disable-line react-hooks/exhaustive-deps
}
