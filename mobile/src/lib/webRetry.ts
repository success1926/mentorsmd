import { useRef } from "react";

// The phone can end a web page's process to save memory, which leaves a blank
// page. Says whether to open the page again by itself: twice in two minutes
// at most, so a page that keeps closing can't go round forever.
export function useAutoReopen() {
  const times = useRef<number[]>([]);
  return {
    mayReopen: () => {
      const now = Date.now();
      times.current = times.current.filter((t) => now - t < 120_000);
      if (times.current.length >= 2) return false;
      times.current.push(now);
      return true;
    },
    // After "Try Again": count from the start.
    startOver: () => { times.current = []; },
  };
}

export const PAGE_CLOSED = "Your phone keeps closing this page, usually because it’s low on memory. Close some other apps, then try again.";
export const PAGE_FAILED = "The page didn’t open. Check your connection and try again.";
