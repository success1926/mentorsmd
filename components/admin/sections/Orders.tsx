"use client";

import { useCallback, useEffect, useState } from "react";
import { KIND_LABEL } from "@/lib/pricing";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { PLATFORM_FEE_PERCENT } from "@/lib/fee";
import { money } from "@/lib/options";
import { shortHours } from "@/lib/hours";
import { PAYOUT_STATUS_LABEL, payoutDayLabel, periodLabel } from "@/lib/payoutRules";
import { csvBody } from "@/lib/csv";
import { GIFT_STATUS_LABEL } from "@/lib/giftOptions";
import { useConfirm } from "@/components/ConfirmDialog";
import { EmptyState, LoadingBlock } from "@/components/ui";
import { LoadFailed } from "@/components/LoadFailed";
import { ShowMore } from "@/components/admin/ShowMore";
import { orderStatus, statusClass } from "@/lib/statusLabels";
import { fmtDay } from "@/lib/format";

// Admin -> Orders & payouts: the money summary (sales, credit, collected,
// fee, paid to mentors, not yet paid out), the monthly payouts to mentors
// (with "Run payouts now" for the Owner and Retry for failed ones), and
// every paid package (from /api/admin/earnings and /api/admin/payouts),
// and gifts parents bought on /gift (/api/admin/gifts, lib/gifts.ts).

// Status words and colours come from lib/statusLabels (the same as the
// student's and mentor's pages). The earnings API sends the package's
// phase rather than its dates, so "waiting on the student" is rebuilt from it.
function statusOf(o: any) {
  const awaiting = o.phase === "AWAITING_STUDENT" ? o.createdAt : null;
  return orderStatus({ ...o, disputed: o.disputeOpen ?? o.disputed, markedCompleteAt: o.markedCompleteAt ?? awaiting, responseDeadline: o.responseDeadline ?? awaiting }, "admin");
}

const PAYOUT_CLS: Record<string, string> = { PAID: "badge-success", FAILED: "badge-danger", PROCESSING: "badge-warning" };

function download(filename: string, header: string[], rows: unknown[][]) {
  const blob = new Blob(["﻿" + csvBody(header, rows)], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const dollars = (cents: number) => (cents / 100).toFixed(2);

// The Paid packages filter tabs.
type OrderFilter = "ALL" | "ACTIVE" | "WAITING" | "PAID" | "REFUNDED" | "GIFT";
// Labels match the status badges (lib/statusLabels, audience "admin").
const ORDER_FILTERS: readonly (readonly [OrderFilter, string])[] = [["ALL", "All"], ["ACTIVE", "Active"], ["WAITING", "Approved, Paid on the 24th"], ["PAID", "Paid to Mentor"], ["REFUNDED", "Refunded as Credit"], ["GIFT", "Gift / Parent Purchase"]];
// Packages shown at first; "Show More" adds this many again.
const PAGE = 50;
function inFilter(o: any, filter: OrderFilter) {
  if (filter === "ALL") return true;
  if (filter === "PAID") return o.status === "RELEASED";
  if (filter === "REFUNDED") return o.status === "REFUNDED";
  if (filter === "WAITING") return o.status === "COMPLETED";
  if (filter === "GIFT") return !!o.giftFrom;
  return o.status === "IN_ESCROW";
}
const hrs = (minutes: number) => (minutes / 60).toFixed(1);

export function Orders() {
  const [earnings, setEarnings] = useState<any>(null);
  const [payouts, setPayouts] = useState<any>(null);
  const [filter, setFilter] = useState<OrderFilter>("ALL");
  const [shown, setShown] = useState(PAGE);
  useEffect(() => setShown(PAGE), [filter]);
  const [share, setShare] = useState<any>(null);
  const [gifts, setGifts] = useState<any[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [owedMsg, setOwedMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [giftMsg, setGiftMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [run, setRun] = useState<any>(null);
  const [failed, setFailed] = useState<{ earnings?: boolean; payouts?: boolean; share?: boolean; gifts?: boolean }>({});
  const { confirm, dialog } = useConfirm();
  const router = useRouter();

  const load = useCallback(() => {
    setFailed({});
    const get = (url: string) => fetch(url).then((r) => (r.ok ? r.json() : Promise.reject()));
    get("/api/admin/earnings").then(setEarnings).catch(() => setFailed((f) => ({ ...f, earnings: true })));
    get("/api/admin/payouts").then(setPayouts).catch(() => setFailed((f) => ({ ...f, payouts: true })));
    get("/api/admin/payouts/share").then(setShare).catch(() => setFailed((f) => ({ ...f, share: true })));
    get("/api/admin/gifts").then((d) => setGifts(d.gifts || [])).catch(() => setFailed((f) => ({ ...f, gifts: true })));
  }, []);
  useEffect(load, [load]);

  async function runNow() {
    const label = periodLabel(payouts.currentPeriod);
    if (!(await confirm({ title: `Run the ${label} Payouts Now?`, body: `Every mentor with connected payouts who hasn't been paid for ${label} yet is paid what they've earned so far. Mentors already paid for ${label} are left alone.`, confirmLabel: "Run Payouts" }))) return;
    setBusy("run");
    setMsg(null);
    const res = await fetch("/api/admin/payouts/run", { method: "POST" }).catch(() => Response.error());
    const d = await res.json().catch(() => ({}));
    setBusy(null);
    if (!res.ok) setMsg({ ok: false, text: d.error || "Couldn't run payouts" });
    else setRun(d);
    load();
    router.refresh(); // the count in the menu
  }

  async function retry(p: any) {
    if (!(await confirm({ title: `Retry the ${periodLabel(p.period)} Payout to ${p.mentor.name}?`, body: `${money(p.amountCents)}. Stripe is checked first, so it can't be sent twice.`, confirmLabel: "Retry" }))) return;
    setBusy(p.id);
    setMsg(null);
    const res = await fetch(`/api/admin/payouts/${p.id}/retry`, { method: "POST" }).catch(() => Response.error());
    const d = await res.json().catch(() => ({}));
    setBusy(null);
    setMsg(res.ok ? { ok: true, text: d.alreadySent ? "Stripe already had this transfer, so it's marked as paid." : "Sent." } : { ok: false, text: d.error || "Retry failed" });
    load();
    router.refresh();
  }

  async function settle(o: any) {
    if (!(await confirm({ title: `Mark ${money(o.amountCents)} as Settled?`, body: `Do this once ${o.studentName} has the money back (refunded in Stripe, or given as credit in People). Nothing is refunded from here; it just stops being held.`, confirmLabel: "Mark as Settled" }))) return;
    setBusy(o.id);
    setOwedMsg(null);
    const res = await fetch(`/api/admin/payouts/owed/${o.id}`, { method: "POST" }).catch(() => Response.error());
    const d = await res.json().catch(() => ({}));
    setBusy(null);
    setOwedMsg(res.ok ? { ok: true, text: "Settled." } : { ok: false, text: d.error || "Couldn't save that. Please try again." });
    load();
  }

  async function settleGift(g: any) {
    if (!(await confirm({ title: `Mark ${money(g.amountCents)} as Settled?`, body: "Do this once the note on this gift is dealt with: the parent has the money back in Stripe, or you all agreed to keep the package. Nothing is refunded from here; the money just stops being held.", confirmLabel: "Mark as Settled" }))) return;
    setBusy(g.id);
    setGiftMsg(null);
    const res = await fetch(`/api/admin/gifts/${g.id}`, { method: "POST" }).catch(() => Response.error());
    const d = await res.json().catch(() => ({}));
    setBusy(null);
    setGiftMsg(res.ok ? { ok: true, text: "Settled." } : { ok: false, text: d.error || "Couldn't save that. Please try again." });
    load();
  }

  const orders: any[] = earnings?.orders || [];
  const list = orders.filter((o) => inFilter(o, filter));
  const plist: any[] = payouts?.payouts || [];
  const failedPayouts = plist.filter((p) => p.status === "FAILED");

  function exportOrders() {
    download(
      "packages.csv",
      ["Date", "Package", "Kind", "Student", "Mentor", "Price", "Added hours", "Paid with credit", "Refunded as credit", "Hours bought", "Hours used", "Hours left", "Status", "Payout", "Bought by parent"],
      list.map((o) => [
        new Date(o.createdAt).toISOString().slice(0, 10), o.title, KIND_LABEL[o.kind] || o.kind || "", o.buyerName, o.sellerName,
        dollars(o.priceCents), dollars(o.topUpCents), dollars(o.creditCents), dollars(o.refundedCreditCents),
        hrs(o.minutesPurchased), hrs(o.minutesUsed), hrs(o.minutesLeft), statusOf(o).label, o.payout ? `${o.payout.period} ${o.payout.status}` : "", o.giftFrom || "",
      ])
    );
  }
  function exportPayouts() {
    download(
      "monthly-payouts.csv",
      ["Period", "Mentor", "Amount", "Students paid", "Fee", "Hours", "Log entries", "Status", "Stripe transfer", "Paid at", "Error"],
      plist.map((p) => [p.period, p.mentor.name, dollars(p.amountCents), dollars(p.grossCents), dollars(p.grossCents - p.amountCents), hrs(p.minutes), p.entryCount, p.status, p.stripeTransferId || "", p.paidAt || "", p.error || ""])
    );
  }

  return (
    <>
      {dialog}
      {earnings?.salesCents !== undefined && (
        <div className="stat-cards">
          {[
            ["Sales (Packages + Added Hours)", earnings.salesCents, "var(--tint-soft)"],
            ["Paid with Credit", earnings.creditUsedCents, "var(--tint-soft)"],
            ["Collected by Card", earnings.collectedCents, "var(--blue)"],
            [`Your ${PLATFORM_FEE_PERCENT}% Fee (on Payouts Sent)`, earnings.platformCutCents, "var(--pink-soft)"],
            ["Paid to Mentors", earnings.paidToSellersCents, "var(--blue)"],
            ["Not Yet Paid Out", earnings.notPaidOutCents, "var(--tint-soft)"],
            ["Credit Issued", earnings.creditIssuedCents, "var(--pink-soft)"],
            ["Credit Students Still Have", earnings.creditOutstandingCents, "var(--tint-soft)"],
            ["Gift Credit Sold (Parents)", earnings.giftCreditSoldCents, "var(--blue)"],
          ].map(([label, cents, bg]: any) => (
            <div key={label} className="stat-card" style={{ background: bg }}>
              <span className="text-secondary">{label}</span>
              <span className="stat-num">{money(cents || 0)}</span>
            </div>
          ))}
        </div>
      )}

      <section className="stack-sm">
        <h2 className="block-title">Money in Stripe</h2>
        <span className="text-muted small">
          The mentors&apos; {100 - PLATFORM_FEE_PERCENT}% stays in Stripe until their hours are paid out. On the 25th, the rest goes to MentorsMD&apos;s bank: your {PLATFORM_FEE_PERCENT}%, after Stripe&apos;s fees.
        </span>
        {failed.share && <LoadFailed onRetry={load} />}
        {!share && !failed.share && <LoadingBlock lines={2} title={false} />}
        {share && (
          <>
            {!share.manualSchedule && <div className="alert alert-danger">Stripe&apos;s payout schedule is automatic, so Stripe can send the mentors&apos; money to your bank too. In Stripe, open Settings → Payouts and set the schedule to Manual. Until then, your share isn&apos;t sent from here.</div>}
            {share.shortCents > 0 && <div className="alert alert-danger">Stripe holds {money(share.shortCents)} less than mentors{share.held.owedBackCents > 0 ? " and students" : ""} may be owed. Add money to the Stripe balance before the 24th, or some payouts could fail.</div>}
            <div className="stat-cards">
              {[
                ["In Stripe Now", share.availableCents + share.pendingCents, "var(--blue)"],
                ["Held for Mentors", share.held.totalCents - share.held.owedBackCents, "var(--tint-soft)"],
                ...(share.held.owedBackCents > 0 ? [["Owed Back to Students", share.held.owedBackCents, "var(--tint-soft)"]] : []),
                ["Ready for Your Bank", share.sendableCents, "var(--pink-soft)"],
              ].map(([label, cents, bg]: any) => (
                <div key={label} className="stat-card" style={{ background: bg }}>
                  <span className="text-secondary">{label}</span>
                  <span className="stat-num">{money(cents)}</span>
                </div>
              ))}
            </div>
            {owedMsg && <div role="status" className={`alert ${owedMsg.ok ? "alert-success" : "alert-danger"}`}>{owedMsg.text}</div>}
            {share.owed.length > 0 && (
              <>
                <div className="alert alert-danger">{share.owed.length === 1 ? "A student paid for something they didn't get. Refund it in Stripe, then mark it as settled." : `${share.owed.length} payments need to go back to students. Refund each one in Stripe, then mark it as settled.`} The money is held until then.</div>
                <div className="card" style={{ padding: "4px 20px" }}>
                  {share.owed.map((o: any) => (
                    <div key={o.id} className="list-row" style={{ flexWrap: "wrap" }}>
                      <div className="grow stack-sm" style={{ gap: 2, minWidth: 200 }}>
                        <b style={{ fontSize: 15 }}>{o.studentName}</b>
                        <span className="text-muted small">{o.reason} · {fmtDay(o.createdAt)}</span>
                      </div>
                      <b>{money(o.amountCents)}</b>
                      <Link href={`/orders/${o.orderId}`} className="btn btn-sm">Open</Link>
                      <button className="btn btn-sm" disabled={busy === o.id} onClick={() => settle(o)}>Mark as Settled</button>
                    </div>
                  ))}
                </div>
              </>
            )}
            {share.sent.map((p: any) => (
              <span key={p.id} className="text-muted small">{periodLabel(p.period)} payouts: {money(p.amountCents)} to your bank · {p.status === "paid" ? "Paid" : p.status === "failed" ? `Failed: ${p.error || "see Stripe"}` : p.status === "canceled" ? "Cancelled" : `Arrives ${fmtDay(p.arrivesAt)}`}</span>
            ))}
          </>
        )}
      </section>

      <section className="stack-sm">
        <div className="between" style={{ flexWrap: "wrap", gap: 10 }}>
          <h2 className="block-title">Monthly Payouts</h2>
          <div className="row-wrap">
            {plist.length > 0 && <button className="btn btn-sm" onClick={exportPayouts}>Download CSV</button>}
            {payouts?.isOwner && <button className="btn btn-sm btn-primary" disabled={busy === "run"} onClick={runNow}>{busy === "run" ? "Running…" : "Run Payouts Now"}</button>}
          </div>
        </div>
        <span className="text-muted small">
          Mentors are paid once a month, on the 24th{payouts?.nextPayoutDay ? ` (next: ${payoutDayLabel(payouts.nextPayoutDay)})` : ""}: everything logged or held since their last payout, plus the unused hours of packages approved by then.
          Hours on a package with an open dispute wait until it&apos;s decided. Mentors who haven&apos;t connected payouts are skipped until they do.
          {payouts?.isOwner ? " Run Payouts Now pays the latest month to anyone not paid for it yet; it never pays anyone twice in a month." : ""}
        </span>
        {failedPayouts.length > 0 && <div className="alert alert-danger">{failedPayouts.length} payout{failedPayouts.length === 1 ? "" : "s"} failed. {failedPayouts.length === 1 ? "It's" : "Each one is"} tried again every day for the first two weeks, as soon as Stripe has enough cleared money. If the error is about the mentor&apos;s Stripe account, they need to fix it there. You can also press Retry.</div>}
        {msg && <div role="status" className={`alert ${msg.ok ? "alert-success" : "alert-danger"}`}>{msg.text}</div>}
        {run && (
          <div className="alert alert-blue stack-sm">
            <b>{periodLabel(run.period)} payouts: {run.paid.length} paid, {run.failed.length} failed, {run.skipped.length} skipped{run.alreadyDone ? `, ${run.alreadyDone} already paid this month` : ""}.{!run.paid.length && !run.failed.length && !run.skipped.length ? " Nobody had anything new to be paid." : ""}</b>
            {run.paid.map((p: any) => <span key={p.payoutId} className="small">Paid {p.name}: {money(p.amountCents)}</span>)}
            {run.failed.map((p: any) => <span key={p.payoutId} className="small">Failed {p.name}: {p.error}</span>)}
            {run.skipped.map((p: any) => <span key={p.mentorId} className="small">Skipped {p.name}: {p.reason}</span>)}
          </div>
        )}
        {failed.payouts && <LoadFailed onRetry={load} />}
        {!payouts && !failed.payouts && <LoadingBlock lines={3} title={false} />}
        {payouts && plist.length === 0 && <EmptyState>No payouts yet. The first one runs on the 24th.</EmptyState>}
        {plist.length > 0 && (
        <div className="card" style={{ padding: "4px 20px" }}>
          {plist.map((p) => (
            <div key={p.id} className="list-row" style={{ flexWrap: "wrap" }}>
              <div className="grow stack-sm" style={{ gap: 2, minWidth: 200 }}>
                <b style={{ fontSize: 15 }}>{periodLabel(p.period)} · {p.mentor.name}</b>
                <span className="text-muted small">
                  {shortHours(p.minutes)} · {p.entryCount} log entr{p.entryCount === 1 ? "y" : "ies"}{p.packagesSettled ? ` · ${p.packagesSettled} package${p.packagesSettled === 1 ? "" : "s"} settled` : ""} · students paid {money(p.grossCents)}, fee {money(p.grossCents - p.amountCents)}
                  {p.stripeTransferId ? ` · ${p.stripeTransferId}` : ""}
                </span>
                {p.error && <span className="small" style={{ color: "var(--danger)" }}>{p.error}</span>}
              </div>
              <b>{money(p.amountCents)}</b>
              <span className={`badge ${PAYOUT_CLS[p.status] || ""}`}>{PAYOUT_STATUS_LABEL[p.status] || p.status}</span>
              {p.canRetry && (
                <button className="btn btn-sm" disabled={busy === p.id} onClick={() => retry(p)}>Retry</button>
              )}
            </div>
          ))}
        </div>
        )}
        {plist.length >= 500 && <span className="text-muted small">Showing the newest 500 payouts.</span>}
      </section>

      <section className="stack-sm">
        <div className="between" style={{ flexWrap: "wrap", gap: 10 }}>
          <h2 className="block-title">Paid Packages</h2>
          {list.length > 0 && <button className="btn btn-sm" onClick={exportOrders}>Download CSV</button>}
        </div>
        <div className="tabs" role="tablist" aria-label="Filter packages">
          {ORDER_FILTERS.map(([k, label]) => (
            <button key={k} type="button" role="tab" className="tab" aria-selected={filter === k} onClick={() => setFilter(k)}>
              {label} {earnings && <span className="tab-count">{orders.filter((o) => inFilter(o, k)).length}</span>}
            </button>
          ))}
        </div>
        {failed.earnings && <LoadFailed onRetry={load} />}
        {!earnings && !failed.earnings && <LoadingBlock lines={4} title={false} />}
        {earnings && list.length === 0 &&
          (orders.length > 0 ? (
            <EmptyState action={<button type="button" className="btn btn-sm" onClick={() => setFilter("ALL")}>Clear Filters</button>}>No packages match this filter.</EmptyState>
          ) : (
            <EmptyState>Nothing here yet.</EmptyState>
          ))}
        {list.length > 0 && (
        <div className="card" style={{ padding: "4px 20px" }}>
          {list.slice(0, shown).map((o) => {
            const st = statusOf(o);
            return (
              <div key={o.id} className="list-row" style={{ flexWrap: "wrap" }}>
                <div className="grow stack-sm" style={{ gap: 2, minWidth: 200 }}>
                  <b style={{ fontSize: 15 }}>
                    {o.title}
                    {o.giftFrom && <span className="badge badge-pink" style={{ marginLeft: 8 }} title={`Bought by ${o.giftFrom} (parent)`}>Gift / Parent Purchase</span>}
                  </b>
                  <span className="text-muted">
                    {o.kind ? `${KIND_LABEL[o.kind] || o.kind} · ` : ""}{o.buyerName} (student) with {o.sellerName} (mentor)
                  </span>
                  {o.kind && (
                    <span className="text-muted small">
                      {shortHours(o.minutesUsed)} used of {shortHours(o.minutesPurchased)} · {shortHours(o.minutesLeft)} left
                      {o.topUpCents > 0 ? ` · added hours ${money(o.topUpCents)}` : ""}
                      {o.creditCents > 0 ? ` · credit applied ${money(o.creditCents)}` : ""}
                      {o.refundedCreditCents > 0 ? ` · refunded as credit ${money(o.refundedCreditCents)}` : ""}
                      {o.payout ? ` · payout ${periodLabel(o.payout.period)} (${PAYOUT_STATUS_LABEL[o.payout.status] || o.payout.status})` : ""}
                    </span>
                  )}
                </div>
                <span className="text-muted small">{money(o.priceCents)}</span>
                <span className={statusClass(st)}>{st.label}</span>
                <Link href={`/orders/${o.id}`} className="btn btn-sm">Open</Link>
              </div>
            );
          })}
          {list.length > shown && <ShowMore onClick={() => setShown((n) => n + PAGE)} />}
        </div>
        )}
        {orders.length >= 2000 && <span className="text-muted small">Showing the newest 2,000 packages.</span>}
        <span className="text-muted small">Disputes are settled from Disputes &amp; flags: packages are refunded as MentorsMD credit, never to the card. Mentors are paid monthly through Stripe Connect.</span>
      </section>

      <GiftsSection gifts={gifts} failed={!!failed.gifts} onRetry={load} onSettle={settleGift} busy={busy} msg={giftMsg} />
    </>
  );
}

// Gifts parents bought on /gift (lib/gifts.ts), paid or not. A paid
// package is also in the list above (tagged); gifted credit is in the
// student's credit history (Admin -> People), where it can be removed like
// any credit if the parent is refunded in Stripe.
function GiftsSection({ gifts, failed, onRetry, onSettle, busy, msg }: { gifts: any[] | null; failed: boolean; onRetry: () => void; onSettle: (g: any) => void; busy: string | null; msg: { ok: boolean; text: string } | null }) {
  const needs = (gifts || []).filter((g) => g.status === "NEEDS_REVIEW");
  function exportGifts() {
    download(
      "gifts.csv",
      ["Date", "Kind", "What", "Amount", "Parent", "Parent email", "Student", "Student email", "Under 18 (parent's answer)", "Status", "Student account ready", "Note for the team"],
      (gifts || []).map((g) => [
        new Date(g.paidAt || g.createdAt).toISOString().slice(0, 10), g.kind === "CREDIT" ? "Credit" : "Package", g.kind === "CREDIT" ? "MentorsMD credit" : `${g.packageTitle || ""}${g.mentorName ? ` with ${g.mentorName}` : ""}`,
        dollars(g.amountCents), g.parentName, g.parentEmail, g.studentName, g.studentEmail, g.studentUnder18 ? "Yes" : "No", GIFT_STATUS_LABEL[g.status] || g.status, g.accountReady ? "Yes" : "No", g.reviewNote || "",
      ])
    );
  }
  return (
    <section className="stack-sm">
      <div className="between" style={{ flexWrap: "wrap", gap: 10 }}>
        <h2 className="block-title">Gifts and Parent Purchases</h2>
        {gifts && gifts.length > 0 && <button className="btn btn-sm" onClick={exportGifts}>Download CSV</button>}
      </div>
      <span className="text-muted small">
        Parents pay as guests on the Gift page: MentorsMD credit, or one of a mentor&apos;s packages for their student. Refunds work like any other order or credit: a package from Disputes &amp; flags, credit from the student in People.
        A card refund to the parent is done in Stripe.
      </span>
      {needs.length > 0 && <div className="alert alert-danger">{needs.length} paid gift{needs.length === 1 ? "" : "s"} need{needs.length === 1 ? "s" : ""} the team: read the note on each one, then mark it as settled.</div>}
      {msg && <div role="status" className={`alert ${msg.ok ? "alert-success" : "alert-danger"}`}>{msg.text}</div>}
      {failed && <LoadFailed onRetry={onRetry} />}
      {!gifts && !failed && <LoadingBlock lines={2} title={false} />}
      {gifts && gifts.length === 0 && <EmptyState>No gifts yet.</EmptyState>}
      {!!gifts?.length && (
      <div className="card" style={{ padding: "4px 20px" }}>
        {gifts.map((g) => (
          <div key={g.id} className="list-row" style={{ flexWrap: "wrap" }}>
            <div className="grow stack-sm" style={{ gap: 2, minWidth: 220 }}>
              <b style={{ fontSize: 15 }}>
                {g.kind === "CREDIT" ? "MentorsMD Credit" : g.packageTitle}
                {g.mentorName ? ` · ${g.mentorName}` : ""}
              </b>
              <span className="text-muted small">
                From {g.parentName} ({g.parentEmail}) to {g.studentName} ({g.studentEmail}){g.studentUnder18 ? " · under 18" : ""} · {fmtDay(g.paidAt || g.createdAt)}
                {g.status === "PAID" ? (g.accountReady ? " · student can log in" : " · student hasn't set up their account yet") : ""}
              </span>
              {g.reviewNote && <span className="small" style={{ color: g.status === "NEEDS_REVIEW" ? "var(--danger)" : undefined }}>{g.reviewNote}</span>}
            </div>
            <span className="text-muted small">{money(g.amountCents)}</span>
            <span className={`badge ${g.status === "PAID" ? "badge-success" : g.status === "NEEDS_REVIEW" ? "badge-danger" : ""}`}>{GIFT_STATUS_LABEL[g.status] || g.status}</span>
            {g.orderId && <Link href={`/orders/${g.orderId}`} className="btn btn-sm">Open</Link>}
            {g.status === "NEEDS_REVIEW" && <button className="btn btn-sm" disabled={busy === g.id} onClick={() => onSettle(g)}>Mark as Settled</button>}
          </div>
        ))}
      </div>
      )}
    </section>
  );
}
