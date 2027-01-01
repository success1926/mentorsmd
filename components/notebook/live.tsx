"use client";

import { useRef, useState } from "react";
import { adopt, peek, settleClash, type SaveFn, type SettleFn, useLive, useLiveRev } from "./editor/liveDoc";
import { toast } from "./toast";

// How a Notebook file is saved (./editor/liveDoc) and what the page says about it.

const url = (docId: string, draftId: string) => `/api/writing/${docId}/drafts/${draftId}`;
async function patch(docId: string, draftId: string, body: unknown): Promise<{ error?: string; version?: number }> {
  const json = JSON.stringify(body);
  // More than the website can receive in one go.
  const size = new Blob([json]).size;
  if (size > 4_200_000) return { error: "Not saved: this file is too big. Move some of it to a new file." };
  // keepalive: a small save still arrives when the page is being closed.
  const r = await fetch(url(docId, draftId), { method: "PATCH", headers: { "Content-Type": "application/json" }, body: json, keepalive: size < 60_000 }).catch(() => null);
  if (!r) return { error: "Not saved yet. Check your connection; we keep trying." };
  const d = await r.json().catch(() => ({}));
  return r.ok ? { version: d.version } : { error: d.error || "Not saved yet. We keep trying." };
}

// Opens one draft (words or a sheet) for saving, before its editor draws.
export function useLiveDraft(docId: string, draftId: string, version: number) {
  const save: SaveFn = (p, n) => patch(docId, draftId, { ...p, version: n });
  const settle: SettleFn = async (mine, keep) => {
    if (keep === "mine") return patch(docId, draftId, { ...mine, keep: "mine" });
    const r = await fetch(`/api/writing/${docId}`, { cache: "no-store" }).catch(() => null);
    const d = r?.ok ? await r.json().catch(() => null) : null;
    const now = d?.drafts?.find((x: { id: string }) => x.id === draftId);
    if (!now) return { error: "Couldn't load the other version. Check your connection." };
    return { version: now.version, values: now.sheet ? { sheet: now.sheet } : { html: now.html } };
  };
  useState(() => adopt(draftId, version, { save, settle }));
  return useLive(draftId);
}

export function SavedLine({ id }: { id: string }) {
  useLiveRev();
  const e = peek(id);
  const bad = e?.state === "clash" || e?.state === "error";
  return <span className={`nb-saved${bad ? " bad" : ""}`} role="status">{e?.state === "saving" ? "Saving…" : e?.state === "clash" ? "Not saved" : e?.state === "error" ? e.msg || "Not saved" : "Saved"}</span>;
}

// Someone else saved while these words were being typed: they stay on screen until one version is picked.
export function ClashBar({ id }: { id: string }) {
  const { state } = useLive(id);
  const [busy, setBusy] = useState(false);
  const live = useRef(true);
  if (state !== "clash") return null;
  const pick = async (keep: "mine" | "theirs") => {
    setBusy(true);
    const err = await settleClash(id, keep);
    if (live.current) setBusy(false);
    if (err) toast(err, { error: true });
    else toast(keep === "mine" ? "Kept yours. The other version is in Earlier Versions." : "Using the other version.", { ms: 4200 });
  };
  return (
    <div className="nb-clash" role="alert">
      <span><b>This changed while you were working.</b> Someone else saved it, or it&apos;s open in another window. What you just did here isn&apos;t saved yet. Pick which to keep.</span>
      <span className="nb-btns">
        <button type="button" className="btn btn-sm" disabled={busy} onClick={() => void pick("theirs")}>Use the Other Version</button>
        <button type="button" className="btn btn-sm btn-primary" disabled={busy} onClick={() => void pick("mine")}>Keep Mine</button>
      </span>
    </div>
  );
}
