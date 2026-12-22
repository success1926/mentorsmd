// Is this package's dispute still waiting for a decision? Used by Admin ->
// Flags, on the server and in the browser.
export function isDisputeOpen(o: { disputed: boolean; disputeResolvedAt?: Date | string | null; status: string }): boolean {
  return o.disputed && !o.disputeResolvedAt && (o.status === "IN_ESCROW" || o.status === "COMPLETED");
}
