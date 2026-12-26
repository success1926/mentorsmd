import type { ChipTone } from "../components/ui";
import { finishPhase, hoursToRespond, type FinishLike } from "./orders";

// One place for what an order's status is called and which colour it gets.
// A copy of the website's lib/statusLabels.ts orderStatus(): keep the two
// the same (labels per audience, and the same tone for each status).
// The website's tones map onto the app's badge (Chip) colours below.

export type StatusTone = "neutral" | "brand" | "warning" | "danger" | "success" | "blue" | "pink";
export type StatusAudience = "student" | "mentor";
export type StatusLabel = { label: string; tone: StatusTone };

export const TONE_CHIP: Record<StatusTone, ChipTone> = {
  neutral: "gray",
  brand: "plain",
  warning: "warn",
  danger: "bad",
  success: "ok",
  blue: "blue",
  pink: "pink",
};

export type StatusOrderLike = FinishLike & { disputeResolvedAt?: string | Date | null };

export function orderStatus(o: StatusOrderLike, audience: StatusAudience = "student", now: Date = new Date()): StatusLabel {
  const disputeOpen = !!o.disputed && !o.disputeResolvedAt;
  if (o.status === "REFUNDED") return { label: "Refunded as Credit", tone: "pink" };
  if (o.status === "CANCELLED") return { label: "Cancelled", tone: "neutral" };
  if (o.status === "PENDING_PAYMENT") return { label: "Awaiting Payment", tone: "neutral" };
  if (disputeOpen && (o.status === "IN_ESCROW" || o.status === "COMPLETED")) return { label: "Disputed", tone: "danger" };
  if (o.status === "RELEASED") return { label: audience === "student" ? "Completed" : "Paid Out", tone: "success" };
  if (o.status === "COMPLETED") return { label: audience === "student" ? "Approved" : "Approved, Paid on the 24th", tone: "blue" };
  const phase = finishPhase({ ...o, disputed: disputeOpen });
  if (phase === "AWAITING_STUDENT") {
    if (audience === "student") {
      const left = hoursToRespond(o, now);
      return { label: left ? `Respond in ${left} h` : "Respond Now", tone: "warning" };
    }
    return { label: "Waiting on Student", tone: "warning" };
  }
  if (o.lastCallUsedAt || o.lastRevisionUsedAt) return { label: o.lastCallUsedAt ? "Last Call Requested" : "Last Revision Requested", tone: "blue" };
  if (o.status === "IN_ESCROW") return { label: "Active", tone: "brand" };
  return { label: o.status, tone: "neutral" };
}
