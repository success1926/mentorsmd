import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { consentByViewToken } from "@/lib/minors";
import { fmtDateTime, fmtDay, money } from "@/lib/format";
import { tzOrDefault } from "@/lib/tz";
import { WithdrawButton } from "./WithdrawButton";

export const dynamic = "force-dynamic";
export const metadata = { title: "Parent page", robots: { index: false } };

const ORDER_STATUS: Record<string, string> = {
  IN_ESCROW: "In progress",
  COMPLETED: "Delivered, waiting for approval",
  RELEASED: "Completed",
  REFUNDED: "Refunded",
  CANCELLED: "Cancelled",
};

// A parent or guardian's private page (#109): their student's orders and
// calls, and a button to withdraw consent. The link was emailed when they
// consented; it stops working when the student turns 18.
export default async function ParentPage({ params }: { params: { token: string } }) {
  const consent = await consentByViewToken(params.token);
  if (!consent) {
    return (
      <div className="page-narrow">
        <div className="card-narrow stack">
          <h1 className="auth-title">This Link Isn&apos;t Active</h1>
          <p className="text-secondary">Parent links stop working when consent is withdrawn or when the student turns 18. Contact us if you need help.</p>
          <Link href="/contact" className="link">Contact Us</Link>
        </div>
      </div>
    );
  }

  // Times are shown in the student's time zone (this page is drawn on the
  // server, which would otherwise use UTC).
  const student = await prisma.user.findUnique({ where: { id: consent.userId }, select: { timeZone: true } });
  const tz = tzOrDefault(student?.timeZone);
  const orders = await prisma.order.findMany({
    where: { buyerId: consent.userId, status: { not: "PENDING_PAYMENT" } },
    orderBy: { createdAt: "desc" },
    take: 100,
    select: {
      id: true, status: true, amount: true, createdAt: true, dueDate: true, disputed: true, packageTitle: true,
      gig: { select: { title: true } },
      seller: { select: { name: true, credential: true } },
      callBookings: { orderBy: { startTime: "asc" }, select: { id: true, startTime: true, endTime: true, status: true } },
    },
  });
  const first = consent.user.name.split(" ")[0];
  // Writing Room: only if the student turned on "Let my parent read my writing".
  const writing = await prisma.user.findUnique({ where: { id: consent.userId }, select: { writingParentView: true } });
  const writingCount = writing?.writingParentView
    ? await prisma.writingDoc.count({ where: { studentId: consent.userId, deletedAt: null, shares: { some: {} } } })
    : null;
  const paid = orders.filter((o) => o.status !== "CANCELLED");
  const calls = orders.flatMap((o) => o.callBookings.map((c) => ({ ...c, gigTitle: o.packageTitle || o.gig.title, mentor: o.seller.name })));

  return (
    <div className="page-narrow stack-lg">
      <div className="stack-sm">
        <span className="eyebrow">Parent Page</span>
        <h1 className="page-title">{consent.user.name}&apos;s Orders and Calls</h1>
        <p className="lede">
          You gave consent on {consent.consentedAt ? fmtDay(consent.consentedAt, { timeZone: tz }) : "file"} (signed &ldquo;{consent.signatureName}&rdquo;). Keep this link private.
        </p>
      </div>

      <section className="stack-sm">
        <h2 className="block-title">Orders</h2>
        <div className="card" style={{ padding: "4px 20px" }}>
          {paid.length === 0 && <p className="text-muted" style={{ padding: "12px 0" }}>{first} hasn&apos;t booked anything yet.</p>}
          {paid.map((o) => (
            <div key={o.id} className="list-row" style={{ flexWrap: "wrap" }}>
              <div className="grow stack-sm" style={{ gap: 2, minWidth: 200 }}>
                <b>{o.packageTitle || o.gig.title}</b>
                <span className="text-muted">
                  Mentor: {o.seller.name}{o.seller.credential ? ` (${o.seller.credential})` : ""} · booked {fmtDay(o.createdAt, { timeZone: tz })}
                  {o.dueDate ? ` · due ${fmtDay(o.dueDate, { timeZone: tz })}` : ""}
                </span>
              </div>
              <b>{money(o.amount)}</b>
              <span className={`badge ${o.status === "REFUNDED" ? "badge-pink" : o.status === "RELEASED" ? "badge-success" : "badge-brand"}`}>
                {o.disputed && ["IN_ESCROW", "COMPLETED"].includes(o.status) ? "Under Review" : ORDER_STATUS[o.status] || o.status}
              </span>
            </div>
          ))}
        </div>
        <span className="text-muted small">Students pay MentorsMD for hours at the mentor's rate. Every call and block of written work is logged, and any refund our team grants is given as MentorsMD credit.</span>
      </section>

      <section className="stack-sm">
        <h2 className="block-title">Calls</h2>
        <div className="card" style={{ padding: "4px 20px" }}>
          {calls.length === 0 && <p className="text-muted" style={{ padding: "12px 0" }}>No calls booked.</p>}
          {calls.map((c) => (
            <div key={c.id} className="list-row" style={{ flexWrap: "wrap" }}>
              <div className="grow stack-sm" style={{ gap: 2 }}>
                <b>{fmtDateTime(c.startTime, { timeZone: tz, zone: true })}</b>
                <span className="text-muted">{c.gigTitle} with {c.mentor}</span>
              </div>
              <span className={`badge ${c.status === "CANCELLED" ? "" : c.endTime < new Date() ? "badge-success" : "badge-brand"}`}>
                {c.status === "CANCELLED" ? "Cancelled" : c.endTime < new Date() ? "Held" : "Upcoming"}
              </span>
            </div>
          ))}
        </div>
        <span className="text-muted small">Calls happen in a private MentorsMD video room and may be recorded for safety; only the mentor on the call and the MentorsMD team can watch a recording, and the team only looks if there&apos;s a problem.</span>
      </section>

      {writingCount !== null && (
        <section className="stack-sm">
          <h2 className="block-title">Writing</h2>
          <div className="card row-wrap" style={{ justifyContent: "space-between", gap: 12 }}>
            <span className="text-secondary">{first} lets you read their essays and their mentors&apos; comments ({writingCount} document{writingCount === 1 ? "" : "s"}).</span>
            <Link href={`/parent/${params.token}/writing`} className="btn btn-sm">Read {first}&apos;s Writing</Link>
          </div>
        </section>
      )}

      <section className="card stack-sm">
        <h2 className="card-title">Withdraw Consent</h2>
        <p className="text-secondary">
          If you withdraw consent, {first}&apos;s account is paused right away: they can&apos;t message mentors or book anything. Our team will contact you about any orders still in progress.
        </p>
        <WithdrawButton token={params.token} name={first} />
      </section>
    </div>
  );
}
