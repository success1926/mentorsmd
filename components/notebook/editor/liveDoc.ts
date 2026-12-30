"use client";

import { useSyncExternalStore } from "react";

// What's been typed in this tab, kept outside the editors, so closing a document and opening it again shows the
// newest words (autosave doesn't refresh the page, so the page's own copy can be older). One entry per draft or file:
// its values, the version the server has, and what hasn't been saved yet. Saves run one after another, each with the
// newest version, also after the editor has closed.
//   edit()   the person changed something: saved a second later
//   flush()  save now
//   adopt()  the page has a copy from the server: taken if it's newer and nothing here is unsaved
// Two windows: the second to save is refused. Its words stay on screen with Keep My Words / Use the Other Words.

export type Values = Record<string, unknown>;
export type SaveResult = { error?: string; version?: number };
export type SaveFn = (patch: Values, version: number) => Promise<SaveResult>;
export type SettleFn = (mine: Values, keep: "mine" | "theirs") => Promise<{ error?: string; version?: number; values?: Values }>;
export type LiveState = "saved" | "saving" | "error" | "clash";
type Entry = { version: number; values: Values; pend: Values; state: LiveState; msg: string; at: string; touched: boolean; swap: number; tries: number; timer: ReturnType<typeof setTimeout> | null; chain: Promise<boolean>; save: SaveFn | null; settle: SettleFn | null };

const all = new Map<string, Entry>();
const subs = new Set<() => void>();
let rev = 0;
const tell = () => { rev++; subs.forEach((f) => f()); };
const CLASH = /another window|reload/i;
const has = (v: Values) => Object.keys(v).length > 0;

const fresh = (version: number): Entry => ({ version, values: {}, pend: {}, state: "saved", msg: "", at: "", touched: false, swap: 0, tries: 0, timer: null, chain: Promise.resolve(true), save: null, settle: null });

// Called when a document opens, and whenever the page brings a copy. true: the server's copy is newer and was taken.
export function adopt(id: string, version: number, fns?: { save: SaveFn; settle: SettleFn }): boolean {
  watch();
  let e = all.get(id);
  if (!e) {
    e = fresh(version);
    all.set(id, e);
  }
  if (fns) Object.assign(e, fns);
  if (version > e.version && !has(e.pend) && e.state !== "saving") {
    Object.assign(e, { version, values: {}, state: "saved" as LiveState, msg: "" });
    return true;
  }
  return false;
}
export function edit(id: string, patch: Values, wait = 1000) {
  const e = all.get(id);
  if (!e) return;
  Object.assign(e.values, patch);
  Object.assign(e.pend, patch);
  e.touched = true;
  if (e.state !== "clash") e.state = "saving";
  if (e.timer) clearTimeout(e.timer);
  e.timer = e.state === "clash" ? null : setTimeout(() => void flush(id), wait);
  tell();
}
export function flush(id: string): Promise<boolean> {
  const e = all.get(id);
  if (!e) return Promise.resolve(true);
  if (e.timer) clearTimeout(e.timer);
  e.timer = null;
  const run = async (): Promise<boolean> => {
    if (e.state === "clash") return false;
    if (!has(e.pend) || !e.save) return true;
    const sent = e.pend;
    e.pend = {};
    e.state = "saving";
    tell();
    const r = await e.save(sent, e.version).catch((): SaveResult => ({ error: "Couldn’t save. Check your connection." }));
    if (r.error) {
      e.pend = { ...sent, ...e.pend };
      e.msg = r.error;
      e.state = CLASH.test(r.error) ? "clash" : "error";
      // Not a clash: keep trying, a little slower each time.
      if (e.state === "error") e.timer = setTimeout(() => void flush(id), Math.min(30_000, 3000 * 2 ** Math.min(4, e.tries++)));
      tell();
      return false;
    }
    if (typeof r.version === "number") e.version = Math.max(e.version, r.version);
    e.tries = 0;
    e.msg = "";
    e.at = new Date().toISOString();
    e.state = has(e.pend) ? "saving" : "saved";
    tell();
    return !has(e.pend) || run();
  };
  const job = e.chain.catch(() => false).then(run);
  e.chain = job;
  return job;
}
export const flushAll = () => Promise.all([...all.keys()].map((id) => flush(id))).then((r) => r.every(Boolean));
// Was anything typed here since the page came from the server?
export const anyTouched = () => [...all.values()].some((e) => e.touched);
export const clearTouched = () => all.forEach((e) => { if (!has(e.pend)) e.touched = false; });

export async function settleClash(id: string, keep: "mine" | "theirs"): Promise<string | null> {
  const e = all.get(id);
  if (!e?.settle) return null;
  const sent = { ...e.values };
  e.pend = {};
  const r = await e.settle({ ...sent }, keep).catch(() => ({ error: "Couldn’t save. Check your connection.", version: undefined, values: undefined }));
  if (r.error) { e.pend = { ...sent, ...e.pend }; return r.error; }
  if (typeof r.version === "number") e.version = r.version;
  // Typed while that was on its way: it still has to be saved.
  const later = keep === "mine" && has(e.pend);
  if (keep === "theirs") {
    e.values = { ...(r.values ?? {}) };
    e.swap++;
  }
  Object.assign(e, { ...(later ? {} : { pend: {} }), state: (later ? "saving" : "saved") as LiveState, msg: "", at: new Date().toISOString(), touched: true });
  tell();
  if (later) void flush(id);
  return null;
}

// The newest copy of something the page has: what's here, when it's at least as new.
export function newest<T extends object>(id: string, version: number, pageCopy: T): T & { version: number } {
  const e = all.get(id);
  // A newer copy from the server wins, unless something here isn't saved yet.
  if (!e || (e.version < version && !has(e.pend) && e.state !== "saving")) return { ...pageCopy, version };
  return { ...pageCopy, ...(e.values as Partial<T>), version: e.version };
}
export const peek = (id: string) => all.get(id);

const subscribe = (f: () => void) => { subs.add(f); return () => void subs.delete(f); };
// Redraws when anything typed or saved here changes.
export const useLiveRev = () => useSyncExternalStore(subscribe, () => rev, () => 0);
// One document's state, for "Saving… / Saved".
export function useLive(id: string) {
  useLiveRev();
  const e = all.get(id);
  return { state: e?.state ?? ("saved" as LiveState), msg: e?.msg ?? "", touched: !!e?.touched, swap: e?.swap ?? 0 };
}
// Leaving the page with something unsaved: save it, and ask the browser to wait. It stays on after the editor closes
// (the words may still be on their way), and saves as soon as the internet is back.
let watching = false;
function watch() {
  if (watching || typeof window === "undefined") return;
  watching = true;
  window.addEventListener("beforeunload", (ev) => {
    if (![...all.values()].some((e) => has(e.pend) || e.state === "saving")) return;
    void flushAll();
    ev.preventDefault();
  });
  document.addEventListener("visibilitychange", () => void (document.visibilityState === "hidden" && flushAll()));
  window.addEventListener("online", () => void flushAll());
}
