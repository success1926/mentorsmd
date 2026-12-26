import Link from "next/link";
import "@/app/styles/parent.css";
import { AuthShell } from "@/components/AuthShell";
import { AreaHero, NumbersBand } from "@/components/AreaHome";
import { prisma } from "@/lib/prisma";
import { consentByViewToken } from "@/lib/minors";
import { fmtDateTime, fmtDay, money } from "@/lib/format";
import { tzOrDefault } from "@/lib/tz";
import { WithdrawButton } from "./WithdrawButton";

export const dynamic = "force-dynamic";
export const metadata = { title: "Parent Page", robots: { index: false } };

const ORDER_STATUS: Record<string, string> = {
  IN_ESCROW: "In Progress",
  COMPLETED: "Completed", // approved; the mentor just hasn't been paid yet
  RELEASED: "Completed",
  REFUNDED: "Refunded",
  CANCELLED: "Cancelled",
};

// A parent or guardian's private page (#109): their student's orders and
// calls, and a button to withdraw consent. The link was emailed when they
// consented; it stops working when the student turns 18.
export default async function ParentPage(props: { params: Promise<{ token: string }> }) {
  const params = await props.params;
  const consent = await consentByViewToken(params.token);
  if (!consent) {
    return (
      <AuthShell title="For Parents and Guardians" body="Your private page shows your student's orders and calls." paint="rose">
        <div className="pr-msg">
          <h1 className="auth-title">This Link Isn&apos;t Active</h1>
          <p className="text-secondary">Parent links stop working when consent is withdrawn or when the student turns 18. Contact us if you need help.</p>
          <Link href="/contact" className="link">Contact Us</Link>
        </div>
      </AuthShell>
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
      callBookings: { orderBy: { startTime: "asc" }, select: { id: true, startTime: true, endTime: true, status: true, outcome: true } },
      topUps: { where: { status: "PAID" }, select: { amountCents: true } },
    },
  });
  // Free intro calls aren't part of an order.
  const introCalls = await prisma.callBooking.findMany({
    where: { kind: "INTRO", studentId: consent.userId },
    orderBy: { startTime: "desc" },
    take: 100,
    select: { id: true, startTime: true, endTime: true, status: true, outcome: true, mentor: { select: { name: true } } },
  });
  const first = consent.user.name.split(" ")[0];
  // Writing Room: only if the student turned on "Let my parent read my writing".
  const writing = await prisma.user.findUnique({ where: { id: consent.userId }, select: { writingParentView: true } });
  const writingCount = writing?.writingParentView
    ? await prisma.writingDoc.count({ where: { studentId: consent.userId, deletedAt: null, shares: { some: {} } } })
    : null;
  const paid = orders.filter((o) => o.status !== "CANCELLED");
  const calls = [
    ...orders.flatMap((o) => o.callBookings.map((c) => ({ ...c, gigTitle: o.packageTitle || o.gig.title, mentor: o.seller.name }))),
    ...introCalls.map((c) => ({ ...c, gigTitle: "Free Intro Call", mentor: c.mentor?.name || "a mentor" })),
  ].sort((a, b) => b.startTime.getTime() - a.startTime.getTime());

  const now = new Date();
  const upcoming = calls.filter((c) => c.status !== "CANCELLED" && c.endTime >= now).sort((a, b) => a.startTime.getTime() - b.startTime.getTime());
  const missed = (c: { outcome: string | null }) => !!c.outcome && c.outcome !== "HELD"; // as on the gift page
  const held = calls.filter((c) => c.status !== "CANCELLED" && c.endTime < now && !missed(c)).length;
  const next = upcoming[0];

  return (
    <div className="pr">
      <AreaHero
        tone="lav"
        title={<><span className="eyebrow">Parent Page</span>{consent.user.name}&apos;s Orders and Calls</>}
        sub={<>You gave consent on {consent.consentedAt ? fmtDay(consent.consentedAt, { timeZone: tz }) : "file"} (signed &ldquo;{consent.signatureName}&rdquo;). Keep this link private.</>}
        side={
          <div className="ar-next">
            <span className="ar-next-k">Next Call</span>
            {next ? (
              <>
                <span className="ar-next-t">{next.mentor}</span>
                <span className="ar-next-d">{fmtDateTime(next.startTime, { timeZone: tz, zone: true })}<br />{next.gigTitle}</span>
              </>
            ) : (
              <span className="pr-call-none">No calls coming up.</span>
            )}
          </div>
        }
      />

      <section className="pr-cols">
        <div>
          <h2 className="ar-h">Orders</h2>
          <p>Students pay MentorsMD for hours at the mentor&apos;s rate. Every call and block of written work is logged, and any refund our team grants is given as MentorsMD credit.</p>
        </div>
        <ul className="pr-list">
          {paid.length === 0 && <li className="pr-none">{first} hasn&apos;t booked anything yet.</li>}
          {paid.map((o) => (
            <li key={o.id} className="pr-row">
              <div className="pr-row-t">
                <b>{o.packageTitle || o.gig.title}</b>
                <small>
                  Mentor: {o.seller.name}{o.seller.credential ? ` (${o.seller.credential})` : ""} · booked {fmtDay(o.createdAt, { timeZone: tz })}
                  {o.dueDate ? ` · due ${fmtDay(o.dueDate, { timeZone: tz })}` : ""}
                </small>
              </div>
              <span className="pr-price">{money(o.amount + o.topUps.reduce((sum, t) => sum + t.amountCents, 0))}</span>
              <span className={`badge ${o.status === "REFUNDED" ? "badge-pink" : o.status === "RELEASED" || (o.status === "COMPLETED" && !o.disputed) ? "badge-success" : "badge-brand"}`}>
                {o.disputed && ["IN_ESCROW", "COMPLETED"].includes(o.status) ? "Under Review" : ORDER_STATUS[o.status] || o.status}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="pr-cols">
        <div>
          <h2 className="ar-h">Calls</h2>
          <p>Calls happen in a private MentorsMD video room and may be recorded for safety; only the mentor on the call and the MentorsMD team can watch a recording, and the team only looks if there&apos;s a problem.</p>
        </div>
        <ul className="pr-list">
          {calls.length === 0 && <li className="pr-none">No calls booked.</li>}
          {calls.map((c) => (
            <li key={c.id} className="pr-row">
              <div className="pr-row-t">
                <b>{fmtDateTime(c.startTime, { timeZone: tz, zone: true })}</b>
                <small>{c.gigTitle} with {c.mentor}</small>
              </div>
              <span className={`badge ${c.status === "CANCELLED" ? "" : c.endTime < now ? (missed(c) ? "" : "badge-success") : "badge-brand"}`}>
                {c.status === "CANCELLED" ? "Cancelled" : c.endTime < now ? (missed(c) ? "Missed" : "Held") : "Upcoming"}
              </span>
            </li>
          ))}
        </ul>
      </section>

      {writingCount !== null && (
        <section className="ar-painted is-rose pr-write">
          <div>
            <h2 className="ar-h">Writing</h2>
            <p>{first} lets you read their essays and their mentors&apos; comments ({writingCount} document{writingCount === 1 ? "" : "s"}).</p>
          </div>
          <Link href={`/parent/${params.token}/writing`} className="btn">Read {first}&apos;s Writing</Link>
        </section>
      )}

      <NumbersBand
        title="At a Glance"
        lines={[
          { label: "Orders", value: String(paid.length) },
          { label: "Calls Held", value: String(held) },
          { label: "Calls Coming Up", value: String(upcoming.length) },
        ]}
      />

      <section className="pr-cols">
        <div><h2 className="ar-h">Withdraw Consent</h2></div>
        <div className="stack" style={{ borderTop: "2px solid var(--ink)", paddingTop: 20 }}>
          <p className="text-secondary">
            If you withdraw consent, {first}&apos;s account is paused right away: they can&apos;t message mentors or book anything. Our team will contact you about any orders still in progress.
          </p>
          <WithdrawButton token={params.token} name={first} />
        </div>
      </section>
    </div>
  );
}
