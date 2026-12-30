import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useAuth } from "./auth";

// Short-lived pieces of the screen: a toast and a bottom sheet. One copy,
// in the root layout (components/ui.tsx Overlays draws them).
type OverlayCtx = {
  toast: (msg: string) => void;
  toastMsg: string | null;
  sheet: SheetBody | null;
  openSheet: (body: SheetBody) => void;
  closeSheet: () => void;
  // Covers the screen while something can't be interrupted ("Opening payment…"); null takes it away.
  cover: string | null;
  setCover: (words: string | null) => void;
};
// A sheet's content is a small component, so it re-renders when the data it shows changes.
export type SheetBody = () => ReactNode;
const OverlayContext = createContext<OverlayCtx | null>(null);

export function OverlayProvider({ children }: { children: ReactNode }) {
  const [toastMsg, setToast] = useState<string | null>(null);
  const [sheet, setSheet] = useState<SheetBody | null>(null);
  const [cover, setCover] = useState<string | null>(null);
  const { user } = useAuth();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toast = useCallback((msg: string) => {
    if (timer.current) clearTimeout(timer.current);
    setToast(msg);
    // Longer messages stay up longer (up to 8 seconds).
    timer.current = setTimeout(() => setToast(null), Math.min(8000, Math.max(2600, msg.length * 60)));
  }, []);
  const openSheet = useCallback((body: SheetBody) => setSheet(() => body), []);
  const closeSheet = useCallback(() => setSheet(null), []);
  // Signed out (also from another device) or on the other account: nothing of theirs stays open.
  useEffect(() => { setSheet(null); }, [user?.id]);
  const value = useMemo(() => ({ toast, toastMsg, sheet, openSheet, closeSheet, cover, setCover }), [toast, toastMsg, sheet, openSheet, closeSheet, cover]);
  return <OverlayContext.Provider value={value}>{children}</OverlayContext.Provider>;
}

export function useOverlay() {
  const c = useContext(OverlayContext);
  if (!c) throw new Error("useOverlay outside OverlayProvider");
  return c;
}
