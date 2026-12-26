import Link from "next/link";
import "@/app/styles/parent.css";
import { AuthShell } from "@/components/AuthShell";
import { AreaHero, NumbersBand } from "@/components/AreaHome";
import { prisma } from "@/lib/prisma";
import { confirmGiftFromStripe, giftByViewToken, giftLine } from "@/lib/gifts";
import { GIFT_STATUS_LABEL } from "@/lib/giftOptions";
import { hoursSummary, shortHours } from "@/lib/hours";
import { fmtDateTime, fmtDay, firstName, money } from "@/lib/format";
import { Alert } from "@/components/ui";
import { ClearGiftDraft } from "./ClearGiftDraft";
import { tzOrDefault } from "@/lib/tz";

export const dynamic = "force-dynamic";
export const metadata = { title: "Your Gift", robots: { index: false } };

const ORDER_STATUS: Record<string, string> = {
  IN_ESCROW: "In Progress",
  COMPLETED: "Completed",
  RELEASED: "Completed",
  REFUNDED: "Refunded as MentorsMD credit",
};

// The private page of a parent who bought a gift (lib/gifts.ts), from the
// link in their receipt email (no account). What was bought, for whom,
// the receipt, and for a package the hours used and left and the calls,
// never any messages. Same look as the consenting parent's page
// (/parent/<token>).
export default async function GiftParentPage(
  props: { params: Promise<{ token: string }>; searchParams: Promise<{ paid?: string; stripe?: string }> }
) {
  const searchParams = await props.searchParams;
  const params = await props.params;
  let gift = await giftByViewToken(params.token);
  if (!gift) {
    return (
      <AuthShell title="Your Gift" body="Your private page shows what you gave and how it is being used." paint="rose">
        <div className="stack">
          <h1 className="auth-title">This Link Isn&apos;t Active</h1>
          <p className="text-secondary">Check you copied the whole link from your receipt email. Contact us if you need help.</p>
          <Link href="/contact" className="link">Contact Us</Link>
        </div>
      </AuthShell>
    );
  }
  // Just back from Stripe: if the webhook hasn't run yet, check the payment ourselves.
  if (gift.status === "PENDING" && searchParams.paid) {
    await confirmGiftFromStripe(gift);
    gift = (await giftByViewToken(params.token))!;
  }

  const [student, order] = await Promise.all([
    gift.studentId ? prisma.user.findUnique({ where: { id: gift.studentId }, select: { timeZone: true, passwordHash: true, minorStatus: true, _count: { select: { accounts: true } } } }) : null,
    gift.orderId
      ? prisma.order.findUnique({
          where: { id: gift.orderId },
          select: {
            id: true, status: true, minutesPurchased: true, disputed: true,
            seller: { select: { name: true, credential: true } },
            hourEntries: { select: { type: true, minutes: true, voidedAt: true, callBookingId: true } },
            callBookings: { orderBy: { startTime: "asc" }, select: { id: true, startTime: true, endTime: true, status: true, outcome: true, kind: true } },
          },
        })
      : null,
  ]);
  const tz = tzOrDefault(student?.timeZone);
  const first = firstName(gift.studentName);
  const setUp = !!student && (!!student.passwordHash || student._count.accounts > 0);
  const h = order ? hoursSummary(order as any) : null;
  const calls = order?.callBookings ?? [];

  return (
    <div className="pr">
      {gift.status === "PAID" && <ClearGiftDraft />}
      <AreaHero
        tone="lav"
        title={<><span className="eyebrow">Your Gift</span>Your Gift to {gift.studentName}</>}
        sub={<>Keep this link private: anyone with it can see this page. It never shows {first}&apos;s messages.</>}
        side={
          <div className="ar-next">
            <span className="ar-next-k">{GIFT_STATUS_LABEL[gift.status] || gift.status}</span>
            <span className="ar-next-t">{money(gift.amountCents)}</span>
            <span className="ar-next-d">{gift.kind === "CREDIT" || !gift.orderId ? "MentorsMD credit" : giftLine(gift)}{gift.paidAt ? <><br />Paid {fmtDay(gift.paidAt, { timeZone: tz })}</> : null}</span>
          </div>
        }
      />

      {(gift.status === "PENDING" || gift.status === "CANCELLED" || gift.status === "NEEDS_REVIEW" || searchParams.stripe === "none") && (
        <div className="stack">
        {gift.status === "PENDING" && (
          <Alert tone="blue">
            {searchParams.paid ? "Thanks! We're confirming your payment with Stripe. Refresh this page in a minute." : "This gift hasn't been paid yet."}
          </Alert>
        )}
        {gift.status === "CANCELLED" && <Alert>Checkout was closed before paying, so nothing was charged. <Link href="/gift" className="link">Start a New Gift</Link>.</Alert>}
        {gift.status === "NEEDS_REVIEW" && <Alert tone="warning">Your payment went through, but our team needs to sort something out with this gift. We&apos;ll email you; you can also <Link href="/contact" className="link">contact us</Link>.</Alert>}
        {searchParams.stripe === "none" && <Alert>Stripe&apos;s receipt isn&apos;t available right now. Stripe also emailed it to you when you paid.</Alert>}
        </div>
      )}

      <section className="pr-cols">
        <div><h2 className="ar-h">What You Gave</h2></div>
        <ul className="pr-list">
          <li className="pr-row">
            <div className="pr-row-t">
              <b>{gift.kind === "CREDIT" || !gift.orderId ? "MentorsMD credit" : giftLine(gift)}</b>
              <small>For {gift.studentName} ({gift.studentEmail}){order ? ` · Mentor: ${order.seller.name}${order.seller.credential ? ` (${order.seller.credential})` : ""}` : ""}</small>
            </div>
            <span className="pr-price">{money(gift.amountCents)}</span>
            <span className={`badge ${gift.status === "PAID" ? "badge-success" : gift.status === "NEEDS_REVIEW" ? "badge-warning" : ""}`}>{GIFT_STATUS_LABEL[gift.status] || gift.status}</span>
          </li>
          {gift.kind === "PACKAGE" && gift.status === "PAID" && !gift.orderId && (
            <li className="pr-none">The package couldn&apos;t be booked when your payment cleared, so the full amount was added to {first}&apos;s account as MentorsMD credit, to use with any mentor.</li>
          )}
          {gift.note && <li className="pr-none" style={{ whiteSpace: "pre-wrap" }}>Your note: {gift.note}</li>}
          {gift.paidAt && (
            <li className="pr-none"><a href={`/api/gift/${params.token}/receipt`} className="link" target="_blank" rel="noopener noreferrer">View Stripe&apos;s card receipt</a></li>
          )}
        </ul>
      </section>

      {gift.status === "PAID" && (
        <section className="pr-cols">
          <div><h2 className="ar-h">{first}&apos;s Account</h2></div>
          <p className="text-secondary" style={{ borderTop: "2px solid var(--ink)", paddingTop: 20, fontSize: 17 }}>
            {setUp
              ? `${first} has a MentorsMD account and can use your gift${student?.minorStatus && student.minorStatus !== "CONSENTED" ? " once a parent or guardian gives consent" : ""}.`
              : `We've emailed ${first} a link to set up their account. If they can't find it, they can use Forgot password on the login page with ${gift.studentEmail}.`}
          </p>
        </section>
      )}

      {order && h && (
        <>
          <section className="pr-cols">
            <div>
              <h2 className="ar-h">Calls</h2>
              <span className="badge badge-brand" style={{ alignSelf: "flex-start" }}>
                {order.disputed && ["IN_ESCROW", "COMPLETED"].includes(order.status) ? "Under Review" : ORDER_STATUS[order.status] || order.status}
              </span>
              <p>Every call and block of written work is logged on the package. Any refund our team grants is given to {first} as MentorsMD credit.</p>
            </div>
            <ul className="pr-list">
              {calls.length === 0 && <li className="pr-none">No calls booked yet.</li>}
              {calls.map((c) => (
                <li key={c.id} className="pr-row">
                  <div className="pr-row-t"><b>{fmtDateTime(c.startTime, { timeZone: tz, zone: true })}</b></div>
                  <span className={`badge ${c.status === "CANCELLED" ? "" : c.endTime < new Date() ? "badge-success" : "badge-brand"}`}>
                    {c.status === "CANCELLED" ? "Cancelled" : c.endTime < new Date() ? (c.outcome && c.outcome !== "HELD" ? "Missed" : "Held") : "Upcoming"}
                  </span>
                </li>
              ))}
            </ul>
          </section>
          <NumbersBand
            title="Hours"
            lines={[
              { label: "Hours Bought", value: shortHours(h.purchased) },
              { label: "Hours Used", value: shortHours(h.used) },
              ...(h.reserved > 0 ? [{ label: "Booked for Upcoming Calls", value: shortHours(h.reserved) }] : []),
              { label: "Hours Left", value: shortHours(h.left) },
              { label: "Calls Held", value: String(h.callsHeld) },
              { label: "Written Feedback", value: String(h.writtenCount) },
            ]}
          />
        </>
      )}

      <p className="text-secondary">Want to give more? <Link href="/gift" className="link">Gift MentorsMD</Link>.</p>
    </div>
  );
}
