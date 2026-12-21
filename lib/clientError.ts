// What a page's error screen does first (all the error.tsx files):
//  1. If the page's code couldn't be fetched (usually a tab left open while the site was updated), reload once, which
//     picks up the new version. Nothing is reported unless the reload didn't help.
//  2. Otherwise tell /api/client-error, which passes it on to Sentry (only when SENTRY_DSN is set). Sent: the page
//     address (no query string), the kind of error, Next's digest code, and where in our own code it happened (file,
//     line, column). Never the error's message, which can hold things people typed.
// Never throws.
const RELOADED_AT = "mmd-reloaded-at";
const RELOAD_GAP_MS = 5 * 60_000; // at most one automatic reload in 5 minutes, so it can't loop
let reloading = false;

export const isStaleCode = (error: { name?: string; message?: string } | null | undefined) =>
  error?.name === "ChunkLoadError" || /^Loading (CSS )?chunk \S+ failed/i.test(error?.message ?? "");

// The first few places in our own page code from an error's stack, e.g. "/_next/static/chunks/123-abc.js:1:2345".
export function codePlaces(stack: string | undefined): string[] {
  return [...(stack ?? "").matchAll(/(\/_next\/static\/[\w\-.~%()[\]/@]+\.js)(?:\?[\w\-=&.]*)?:(\d{1,7}):(\d{1,7})/g)].slice(0, 6).map((m) => `${m[1]}:${m[2]}:${m[3]}`);
}

function reloadOnce(): boolean {
  if (reloading) return true;
  if (navigator.onLine === false) return false; // a reload would lose even the error screen
  const last = Number(sessionStorage.getItem(RELOADED_AT)) || 0;
  if (Date.now() - last < RELOAD_GAP_MS) return false;
  sessionStorage.setItem(RELOADED_AT, String(Date.now()));
  reloading = true;
  window.location.reload();
  return true;
}

export function handlePageError(error: (Error & { digest?: string }) | null | undefined, where: "page" | "global") {
  try {
    if (isStaleCode(error) && reloadOnce()) return;
  } catch {
    // no session storage (private browsing): report it instead
  }
  try {
    const body = JSON.stringify({ path: window.location.pathname, name: error?.name || "Error", digest: error?.digest, where, at: codePlaces(error?.stack) });
    fetch("/api/client-error", { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true }).catch(() => {});
  } catch {
    // ignore
  }
}
