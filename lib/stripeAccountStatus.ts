// Is a mentor's Stripe account actually ready to be paid? Having a
// stripeAccountId isn't enough: it's saved before the mentor is sent to
// Stripe's form, so someone who leaves halfway still has one. Asks Stripe
// (v2 Accounts) directly. Server only.
const STRIPE_VERSION = "2026-08-26.preview";

export type PayoutAccountStatus = {
  ready: boolean;
  // Stripe's own status of the "receive transfers" capability, when given.
  transfers: string | null;
  outstandingItems: string[];
  error?: string;
  httpStatus?: number;
};

export async function payoutAccountStatus(accountId: string): Promise<PayoutAccountStatus> {
  const url = `https://api.stripe.com/v2/core/accounts/${encodeURIComponent(accountId)}?include=requirements&include=configuration.recipient&include=identity`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`, "Stripe-Version": STRIPE_VERSION },
    cache: "no-store",
  });
  const account = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error("Stripe account lookup failed:", account);
    return { ready: false, transfers: null, outstandingItems: [], error: account?.error?.message || "Couldn't check status", httpStatus: res.status };
  }

  // Requirements blocking now. v2 puts the status either on the entry or
  // under minimum_deadline; both are checked.
  const entries: any[] = account.requirements?.entries || [];
  const blocking = ["currently_due", "past_due"];
  const outstandingItems = entries
    .filter((e) => blocking.includes(e?.status) || blocking.includes(e?.minimum_deadline?.status))
    .map((e) => e.requirement || e.field || e.description || e.reason || "A detail on your Stripe account");

  // The real test: can this account receive transfers?
  const transfers: string | null = account.configuration?.recipient?.capabilities?.stripe_balance?.stripe_transfers?.status ?? null;
  const ready = transfers ? transfers === "active" : outstandingItems.length === 0;
  return { ready, transfers, outstandingItems };
}

// For checkout and payouts. "unknown" means Stripe couldn't be asked right now
// (tried twice): nothing is charged or sent, but nobody is told the mentor
// isn't set up either.
export type PayoutsState = "ready" | "not_ready" | "unknown";
export async function payoutsState(accountId: string | null | undefined): Promise<PayoutsState> {
  if (!accountId) return "not_ready";
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt) await new Promise((done) => setTimeout(done, 500));
    try {
      const status = await payoutAccountStatus(accountId);
      if (!status.error) return status.ready ? "ready" : "not_ready";
      // Stripe answered that there's no such account (or it isn't ours).
      if (status.httpStatus === 404 || status.httpStatus === 403) return "not_ready";
    } catch (err) {
      console.error("Stripe account check failed", accountId, err);
    }
  }
  return "unknown";
}

export async function payoutsReady(accountId: string | null | undefined): Promise<boolean> {
  return (await payoutsState(accountId)) === "ready";
}
