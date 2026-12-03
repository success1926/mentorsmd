// Keeps the server running until background work is done.
//
// Next.js shows visitors the saved copy of cached data and refreshes it after
// answering. For page-to-page clicks, Next 14 decides what to wait for before
// the page has started any refresh, so the hosting could pause the server in
// the middle of a database read. The read then failed ("can't reach database
// server", "timed out fetching a new connection") when the server woke up.
//
// Vercel gives every request a waitUntil (what @vercel/functions uses too).
// Outside Vercel there's nothing to pause the server, so this does nothing.

type RequestContext = { get?: () => { waitUntil?: (p: Promise<unknown>) => void } | undefined };

// Next saves the fresh result (one small request) right after the read ends.
const SAVE_MS = 1500;

export function finishInBackground(work: Promise<unknown>) {
  try {
    const context = (globalThis as Record<symbol, unknown>)[Symbol.for("@vercel/request-context")] as RequestContext | undefined;
    context?.get?.()?.waitUntil?.(work.catch(() => {}).then(() => new Promise((done) => setTimeout(done, SAVE_MS))));
  } catch {
    // Not allowed right now: the work still runs, as before.
  }
}

// The same function, but whatever it starts is always allowed to finish.
export function finishing<A extends unknown[], R>(fn: (...args: A) => Promise<R>) {
  return (...args: A): Promise<R> => {
    const work = fn(...args);
    finishInBackground(work);
    return work;
  };
}
