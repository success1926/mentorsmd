"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";

type Confirm = (o: { title: string; body?: string; confirmLabel?: string; cancelLabel?: string; danger?: boolean }) => Promise<boolean>;

// Asks before leaving a page with unsaved typing: closing or reloading the
// tab (the browser's own question) and links inside the site (ours, from
// useConfirm). onLeave runs when they choose to leave. The browser's Back
// button isn't covered (useUnsavedForm keeps the words for that).
export function useUnsavedWarning(dirty: boolean, confirm: Confirm, onLeave?: () => void) {
  const router = useRouter();
  const ask = useRef(confirm);
  ask.current = confirm;
  const left = useRef(onLeave);
  left.current = onLeave;
  useEffect(() => {
    if (!dirty) return;
    const unload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    const click = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = e.target instanceof Element ? e.target.closest("a[href]") : null;
      if (!(a instanceof HTMLAnchorElement) || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin || url.pathname.startsWith("/api/") || url.pathname === window.location.pathname) return;
      e.preventDefault();
      e.stopImmediatePropagation(); // Next's own link handling, and a second unsaved form
      ask.current({ title: "Leave Without Saving?", body: "What you typed here isn't saved yet.", confirmLabel: "Leave", cancelLabel: "Stay", danger: true }).then((ok) => {
        if (!ok) return;
        left.current?.();
        router.push(url.pathname + url.search + url.hash);
      });
    };
    window.addEventListener("beforeunload", unload);
    document.addEventListener("click", click, true);
    return () => {
      window.removeEventListener("beforeunload", unload);
      document.removeEventListener("click", click, true);
    };
  }, [dirty, router]);
}
