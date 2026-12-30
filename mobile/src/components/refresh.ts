import { useFocusEffect } from "expo-router";
import { useCallback, useRef } from "react";
import { AppState } from "react-native";
import { useApi } from "../lib/api";

// Reloads a screen's data each time it comes back into view (or the app
// comes back to the front on it), and every `everyMs` while it's on screen (e.g. an open chat). The timer uses
// `poll` (lib/api.ts useApi), which waits for a slow answer instead of asking over it.
export function useRefresh(reload: () => void, everyMs?: number, poll: () => void = reload) {
  const focused = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (focused.current) reload();
      focused.current = true;
      const sub = AppState.addEventListener("change", (s) => { if (s === "active") reload(); });
      const t = everyMs ? setInterval(() => { if (AppState.currentState !== "background") poll(); }, everyMs) : null;
      return () => { sub.remove(); if (t) clearInterval(t); };
    }, [reload, everyMs, poll])
  );
}

// After either person blocks the other, a call can be cancelled until it starts.
export function useBlocked(userId?: string) {
  const q = useApi<{ iBlocked: boolean; theyBlocked: boolean }>(userId ? `/api/blocks?userId=${encodeURIComponent(userId)}` : null);
  return !!(q.data?.iBlocked || q.data?.theyBlocked);
}
