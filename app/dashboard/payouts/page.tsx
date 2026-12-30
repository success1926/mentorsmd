"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { useBackFromStripe } from "@/lib/hooks/useBackFromStripe";
import { LoadFailed } from "@/components/LoadFailed";
import { Alert, Collapsible, Icon, ICONS, PageHeader } from "@/components/ui";
import { fmtDay, money } from "@/lib/format";
import { PaidTotal } from "@/components/Moments";
import { PLATFORM_FEE_PERCENT } from "@/lib/fee";
import { shortHours } from "@/lib/hours";
import { PAYOUT_STATUS_LABEL, payoutDayLabel, periodLabel } from "@/lib/payoutRules";

type Status = { connected: boolean; started: boolean; outstandingItems?: string[]; error?: string };

// Turns Stripe requirement ids like "individual.verification.document"
// into something a person can read.
function readable(item: string) {
  return item
    .replace(/[._]/g, " ")
    .replace(/\bdob\b/i, "date of birth")
    .replace(/\bssn last 4\b/i, "last 4 of SSN")
    .replace(/^\w/, (c) => c.toUpperCase());
}

export default function PayoutsPage() {
  const { data: session } = useSession();
  const role = (session?.user as any)?.role;
  const [status, setStatus] = useState<Status | null>(null);
  const [checking, setChecking] = useState(true);
  const [connecting, setConnecting] = useState(false);
  useBackFromStripe(() => setConnecting(false));
  const [error, setError] = useState("");
  const [earnings, setEarnings] = useState<any>(null);
  const [failed, setFailed] = useState(false);

  function loadStatus() {
    setChecking(true);
    fetch("/api/stripe/status")
      .then((res) => (res.ok ? res.json() : Promise.reject()))
      .then((data) => setStatus(data))
      .catch(() => setStatus({ connected: false, started: false, error: "Couldn't check status" }))
      .finally(() => setChecking(false));
  }

  const loadEarnings = useCallback(() => {
    setFailed(false);
    fetch("/api/me/payouts")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then(setEarnings)
      .catch(() => setFailed(true));
  }, []);

  useEffect(() => {
    if (role !== "SELLER") return;
    loadStatus();
    loadEarnings();
  }, [role, loadEarnings]);

  async function handleConnect() {
    setConnecting(true);
    setError("");
    try {
      const res = await fetch("/api/stripe/connect", { method: "POST" }).catch(() => Response.error());
      const data = await res.json().catch(() => ({}));
      if (data.url) {
        window.location.href = data.url;
        return;
      }
      setError(data.error || "Stripe didn't return a link. Try again in a minute.");
    } catch (err: any) {
      setError(err.message || "Something went wrong contacting the server.");
    }
    setConnecting(false);
  }

  if (session && role !== "SELLER") return <div className="page-mid"><div className="alert">This page is for mentor accounts. <Link href="/account" className="link">Your Account</Link></div></div>;

  const past: any[] = earnings?.past || [];
  const paidTotal = past.filter((p) => p.status === "PAID").reduce((s, p) => s + p.amountCents, 0);

  return (
    <div className="page-mid stack-lg">
      <PageHeader title="Payouts" lede={`Paid monthly, on the 24th, for every hour you work. You keep ${100 - PLATFORM_FEE_PERCENT}%; MentorsMD keeps ${PLATFORM_FEE_PERCENT}%.`} />

      <div className="card stack">
        <div className="between">
          <b className="card-title">Bank Account</b>
          {!checking && status?.connected && <span className="badge badge-success">✓ Connected</span>}
          {!checking && status && !status.connected && !status.error && <span className="badge badge-warning">{status.started ? "Setup Not Finished" : "Not Connected"}</span>}
        </div>
        {checking ? (
          <span className="text-muted">Checking status…</span>
        ) : status?.connected ? (
          <span className="text-secondary">You&apos;re set. Your monthly payout goes to your bank automatically on the 24th.</span>
        ) : (
          <>
            <span className="text-secondary">
              {status?.error
                ? "Couldn't check your bank account with Stripe just now. Try Refresh Status in a minute."
                : status?.started
                ? "You started setup, but Stripe still needs a bit more before you can be paid."
                : "Connect a bank account to get paid. Stripe collects your bank details, tax info and ID directly. None of it is stored on MentorsMD."}
            </span>
            {status?.outstandingItems && status.outstandingItems.length > 0 && (
              <div className="alert alert-warning">
                <b>Stripe Still Needs:</b>
                <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
                  {status.outstandingItems.map((item, i) => <li key={i}>{readable(item)}</li>)}
                </ul>
              </div>
            )}
            <button onClick={handleConnect} disabled={connecting} className="btn btn-primary" style={{ alignSelf: "flex-start" }}>
              {connecting ? "Opening Stripe…" : status?.started ? "Finish Setup" : "Connect Bank Account"}
            </button>
            {error && <Alert tone="danger">{error}</Alert>}
          </>
        )}
        {!checking && (
          <button onClick={loadStatus} className="btn btn-ghost btn-sm btn-flush" style={{ alignSelf: "flex-start", color: "var(--muted)" }}>
            Refresh Status
          </button>
        )}
      </div>

      {failed && <LoadFailed text="Couldn't load your earnings." onRetry={loadEarnings} />}
      {!failed && <div className="stat-cards" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
        <div className="stat-card" style={{ background: "var(--blue)" }}>
          <span className="text-secondary">Earned, Not Yet Paid</span>
          <span className="stat-num">{earnings ? money(earnings.unpaidCents) : "…"}</span>
          <span className="text-muted">{earnings ? `Next payout: ${payoutDayLabel(earnings.nextPayoutDay)}` : ""}{earnings?.heldCents > 0 ? ` · ${money(earnings.heldCents)} held by a dispute` : ""}</span>
        </div>
        <div className="stat-card">
          <span className="text-secondary">Paid to You</span>
          {earnings ? <PaidTotal cents={paidTotal} paidIds={past.filter((p) => p.status === "PAID").map((p) => String(p.id))} /> : <span className="stat-num">…</span>}
          <span className="text-muted">{past.filter((p) => p.status === "PAID").length} monthly payout{past.filter((p) => p.status === "PAID").length === 1 ? "" : "s"}, after the {PLATFORM_FEE_PERCENT}% fee</span>
        </div>
      </div>}

      <div className="card stack-sm">
        <b className="card-title row"><Icon d={ICONS.lock} size={18} /> How Payouts Work</b>
        <ol className="text-secondary" style={{ margin: 0, paddingLeft: 20, lineHeight: 1.7 }}>
          <li>Students pay MentorsMD for hours at your rate.</li>
          <li>Each call held and each block of written work you log is added to your earnings ({100 - PLATFORM_FEE_PERCENT}% of the hour).</li>
          <li>When a package is approved (by the student, or automatically after 48 hours), its unused hours are added too.</li>
          <li>On the 24th of each month, everything not yet paid goes to your bank in one Stripe payout. Hours on a package with an open dispute wait until it&apos;s decided.</li>
        </ol>
      </div>

      {past.length > 0 && (
        <Collapsible title="Payout History" count={past.length} defaultOpen>
          {past.map((p) => (
            <div key={p.id} className="list-row">
              <span className="grow"><span className="nowrap">{periodLabel(p.period)}</span> · <span className="nowrap">{shortHours(p.minutes)}</span></span>
              <span className="text-muted nowrap">{p.paidAt ? fmtDay(p.paidAt) : p.status === "FAILED" ? "Delayed, we're on it" : PAYOUT_STATUS_LABEL[p.status] || p.status}</span>
              <b>{money(p.amountCents)}</b>
            </div>
          ))}
        </Collapsible>
      )}
    </div>
  );
}
