"use client";

import { useState } from "react";
import { useSession } from "next-auth/react";
import { useNavStatus } from "@/components/NavStatus";
import { clearAllDrafts } from "@/lib/formDraft";

// "Switch to Mentor" / "Switch to Student", for people with both (lib/sides.ts).
// Shows nothing for everyone else. Used in the top bar's menus and in the
// student and mentor areas. The login itself changes in lib/auth.ts.

export const sideName = (role: string) => (role === "SELLER" ? "Mentor" : "Student");

// Where a switch in progress is headed. If the other side needs a 2-step code,
// SessionWatcher.tsx may send the page to the code step first; it uses this,
// so both ways end up in the same place (not on a page of the old side).
let destination: string | null = null;
export const switchDestination = () => destination;

// Changes this login to the other side and opens it. False if it couldn't.
export function useSwitchSide() {
  const { update } = useSession();
  return async (role: "BUYER" | "SELLER", to = "/dashboard") => {
    destination = to;
    const session: any = await update({ switchSide: role }).catch(() => null);
    // (Or role + "_2FA": they enter a 2-step code first, then land on `to`.)
    const now = String(session?.user?.role || "");
    if (!now.startsWith(role)) {
      destination = null;
      return false;
    }
    clearAllDrafts();
    // A full load, so nothing from the other side stays on screen.
    window.location.assign(now === role ? to : `/two-step?next=${encodeURIComponent(to)}`);
    return true;
  };
}

export function SwitchSideButton({ className }: { className?: string }) {
  const other = useNavStatus()?.otherSide;
  const switchTo = useSwitchSide();
  const [state, setState] = useState<"idle" | "busy" | "failed">("idle");
  if (!other) return null;
  return (
    <button
      type="button"
      className={className}
      style={{ display: "flex", alignItems: "center", gap: 10 }}
      disabled={state === "busy"}
      onClick={async () => {
        setState("busy");
        if (!(await switchTo(other.role))) setState("failed");
      }}
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4" />
      </svg>
      <span>{state === "busy" ? "Switching…" : state === "failed" ? "Couldn't Switch. Try Again" : `Switch to ${sideName(other.role)}`}</span>
      {other.unread > 0 && state === "idle" && <span className="count-badge" aria-label={`${other.unread} unread there`}>{other.unread > 99 ? "99+" : other.unread}</span>}
    </button>
  );
}
