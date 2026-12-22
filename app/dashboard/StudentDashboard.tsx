"use client";

// The student's Home (painted look Dec 2026; components/AreaHome.tsx): the
// greeting with the next call, "Needs Your Attention" (a package marked
// complete with the hours left to respond, a call coming up soon, unread
// messages, the mentor suggesting more hours, running low on hours), the
// active packages as a list that moves on by itself (Book a Call / Message /
// Add Hours), the calls coming up, then hours used and MentorsMD credit.
import { useEffect, useState } from "react";
import Link from "next/link";
import { AddHoursModal, BookCallModal, LowHoursBadge, postJson, showLowHours } from "@/components/Packages";
import { AreaHead, AreaHero, AttentionList, NextCallCard, NumbersBand, PackageSheet, TimedList, greeting, type AttentionLine } from "@/components/AreaHome";
import { Alert, LoadingBlock, PersonAvatar, StatusBadge } from "@/components/ui";
import { notifyPackagesChanged, useNavStatus } from "@/components/NavStatus";
import { finishPhase, hoursToRespond, studentActions } from "@/lib/finishing";
import { hoursSummary, shortHours, TOP_UP_HOURS } from "@/lib/hours";
import { JOIN_OPENS_MINUTES_BEFORE, joinState } from "@/lib/calls";
import { firstName as first, fmtDateTime as fmtWhen, money } from "@/lib/format";
import { useConfirm } from "@/components/ConfirmDialog";

const DAY = 24 * 3600_000;

// "Suggested adding 2 hours to this package." from the mentor (see
// /api/orders/[id]/suggest-hours), if it's recent and no hours were added
// since. Returns the number of hours suggested.
function suggestedHours(p: any): number | null {
  const m = p.latestTheirs;
  if (!m?.body || finishPhase(p) !== "WORKING") return null;
  const match = /^Suggested adding (\d+) hours?\b/.exec(m.body);
  if (!match) return null;
  const at = new Date(m.createdAt).getTime();
  if (Date.now() - at > 7 * DAY) return null;
  if ((p.topUps || []).some((t: any) => t.paidAt && new Date(t.paidAt).getTime() > at)) return null;
  const n = Number(match[1]);
  return TOP_UP_HOURS.includes(n) ? n : null;
}

export function StudentDashboard({ name }: { name: string; viewerId: string }) {
  const [packages, setPackages] = useState<any[] | null>(null);
  const [loadedCalls, setLoadedCalls] = useState<any[]>([]);
  const calls = loadedCalls.filter((c) => joinState(c) !== "ended");
  // Unread messages and credit: the page's one status load (components/NavStatus.tsx).
  const status = useNavStatus();
  const credit = status?.student ? status.student.creditCents : null;
  const unread = status?.unread ?? 0;
  const [booking, setBooking] = useState<any>(null);
  const [adding, setAdding] = useState<{ order: any; hours?: number } | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const { confirm, dialog } = useConfirm();

  const [failed, setFailed] = useState(false); // packages couldn't be loaded (what's already shown stays)

  function load() {
    const json = (r: Response) => (r.ok ? r.json() : Promise.reject(new Error("Not loaded")));
    fetch("/api/packages").then(json).then((d) => { setPackages(d.packages || []); setFailed(false); }).catch(() => setFailed(true));
    fetch("/api/me/calendar").then(json).then((d) => setLoadedCalls(d.upcoming || [])).catch(() => {});
  }
  // Again every minute while the page is open, and on coming back to it.
  useEffect(() => {
    load();
    const again = () => { if (document.visibilityState === "visible") load(); };
    const t = setInterval(again, 60_000);
    document.addEventListener("visibilitychange", again);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", again); };
  }, []);

  async function approve(p: any) {
    if (!(await confirm({ title: `Approve ${p.title}?`, body: `${first(p.seller?.name) || "Your mentor"} is paid for the hours, including any unused ones.`, confirmLabel: "Approve" }))) return;
    setBusy(p.id);
    setError("");
    const r = await postJson(`/api/orders/${p.id}/finish`, { action: "APPROVE", note: "" });
    setBusy("");
    if (!r.ok) return setError(r.data.error || "Something went wrong.");
    notifyPackagesChanged();
    load();
  }

  const now = Date.now();
  const all = packages || [];
  const active = all.filter((p) => ["WORKING", "AWAITING_STUDENT", "DISPUTED"].includes(finishPhase(p)));
  const firstName = first(name);

  // ---------- What's next ----------
  const next: AttentionLine[] = [];
  for (const p of active.filter((p) => finishPhase(p) === "AWAITING_STUDENT")) {
    const left = hoursToRespond(p);
    const can = studentActions(p);
    next.push({
      key: `done${p.id}`,
      tone: "ok",
      title: <b>{p.seller?.name} marked {p.title} complete</b>,
      sub: `Respond ${left ? `in ${left} h` : "now"}, or it's approved automatically`,
      subTone: "warn",
      actions: (
        <>
          <button className="btn btn-sm btn-primary" disabled={busy === p.id} onClick={() => approve(p)}>Approve</button>
          <Link href={`/orders/${p.id}`} className="btn btn-sm">{can.lastRevision || can.lastCall ? "One Last Call or Revision" : "Respond"}</Link>
        </>
      ),
    });
  }
  for (const p of active.filter((p) => finishPhase(p) === "DISPUTED")) {
    next.push({ key: `disp${p.id}`, tone: "warn", title: <b>Your dispute on {p.title} is open</b>, sub: "The MentorsMD team is reviewing it. You can add details on the package page.", actions: <Link href={`/orders/${p.id}`} className="btn btn-sm">View</Link> });
  }
  for (const c of calls.filter((c) => new Date(c.startTime).getTime() - now < 2 * DAY)) {
    const open = joinState(c) === "open";
    next.push({
      key: `call${c.id}`,
      tone: "",
      title: open ? <b>Your call with {c.withName} is open</b> : <b>Your call with {c.withName} starts {fmtWhen(c.startTime)}</b>,
      sub: `${open ? "Join now" : `Join opens ${JOIN_OPENS_MINUTES_BEFORE} minutes before`} · ${c.kind === "INTRO" ? "Free intro call" : c.title}`,
      actions: <Link href={`/calls/${c.id}`} className={`btn btn-sm ${open ? "btn-primary" : ""}`}>{open ? "Join Call" : "Call Page"}</Link>,
    });
  }
  let packageUnread = 0;
  for (const p of active.filter((p) => p.newMessages > 0)) {
    packageUnread += p.newMessages;
    next.push({
      key: `msg${p.id}`,
      tone: "danger",
      title: <b>{p.seller?.name} replied</b>,
      sub: `${p.newMessages} new message${p.newMessages === 1 ? "" : "s"} · ${p.title}`,
      actions: <Link href={`/orders/${p.id}#messages`} className="btn btn-sm">Read</Link>,
    });
  }
  if (unread - packageUnread > 0) {
    const n = unread - packageUnread;
    next.push({ key: "msgs", tone: "danger", title: <b>You have {n} unread message{n === 1 ? "" : "s"}</b>, actions: <Link href="/messages" className="btn btn-sm">Read</Link> });
  }
  for (const p of active) {
    const hours = suggestedHours(p);
    if (hours) {
      next.push({
        key: `sug${p.id}`,
        tone: "",
        title: <b>{p.seller?.name} suggested {hours} more hour{hours === 1 ? "" : "s"}</b>,
        sub: `For ${p.title}${p.rateCents ? ` · ${money(p.rateCents)}/hr` : ""}`,
        actions: <button className="btn btn-sm" onClick={() => setAdding({ order: p, hours })}>Review</button>,
      });
    } else if (showLowHours(p)) {
      next.push({
        key: `low${p.id}`,
        tone: "warn",
        title: <b>{shortHours(hoursSummary(p).left)} left on {p.title}</b>,
        sub: `with ${p.seller?.name} · booked calls count as used`,
        actions: <button className="btn btn-sm" onClick={() => setAdding({ order: p })}>Add Hours</button>,
      });
    }
  }
  // The optional "About you", until it's filled in.
  if (status?.student && !status.student.profileFilled) {
    next.push({
      key: "about",
      tone: "",
      title: <b>Tell Mentors a Bit About You</b>,
      sub: "When you apply, your stage and what you want help with. 1 minute, only your mentors see it.",
      actions: <Link href="/about-you" className="btn btn-sm">Add</Link>,
    });
  }

  const days = new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
  const usedMinutes = all.reduce((sum, p) => sum + hoursSummary(p).used, 0);

  return (
    <div className="page ar-home">
      {dialog}
      <AreaHero
        tone="lav"
        title={`${greeting()}${firstName ? `, ${firstName}` : ""}`}
        sub={days}
        actions={
          <>
            <Link href="/mentors" className="btn btn-primary">{packages !== null && all.length === 0 ? "Find Your First Mentor" : "Find a Mentor"}</Link>
            <Link href="/messages" className="btn">Messages{unread > 0 ? ` (${unread})` : ""}</Link>
          </>
        }
        side={
          <NextCallCard
            call={calls[0] || null}
            calendarHref="/calendar"
            empty={
              <>
                <span className="ar-next-t">No Calls Booked</span>
                <span className="ar-next-d">Book a free 15-minute intro call with any mentor, or a call from one of your packages.</span>
                <div className="row-wrap">
                  <Link href="/mentors" className="btn btn-sm btn-primary">Browse Mentors</Link>
                  <Link href="/calendar" className="btn btn-sm">Calendar</Link>
                </div>
              </>
            }
          />
        }
      />

      {error && <Alert tone="danger">{error}</Alert>}

      {packages !== null && next.length > 0 && (
        <section aria-label="Needs your attention">
          <AreaHead title="Needs Your Attention" note={<span className="text-muted small">{next.length} {next.length === 1 ? "thing" : "things"}</span>} />
          <AttentionList lines={next} />
        </section>
      )}

      <section aria-label="Your packages">
        <AreaHead title="Your Packages" href={all.length > 0 ? "/orders" : undefined} link={`All ${all.length} Package${all.length === 1 ? "" : "s"}`} />
        {packages === null && !failed && <LoadingBlock title={false} lines={3} />}
        {packages === null && failed && (
          <div className="ar-empty">
            <b>Couldn&apos;t Load Your Packages</b>
            <span>Check your connection and try again.</span>
            <button className="btn btn-primary btn-sm" onClick={() => { setFailed(false); load(); }}>Try Again</button>
          </div>
        )}
        {packages !== null && active.length === 0 && (
          <div className="ar-empty">
            <b>{all.length ? "No Active Packages" : "Find Your First Mentor"}</b>
            <span>Message a mentor or book a free 15-minute intro call, then buy hours from their profile.</span>
            <Link href="/mentors" className="btn btn-primary btn-sm">Browse Mentors</Link>
          </div>
        )}
        <TimedList
          label="Your packages"
          rows={active.map((p) => ({
            key: p.id,
            title: (
              <>
                {p.title}
                {p.newMessages > 0 && <span className="count-badge" aria-label={`${p.newMessages} new message${p.newMessages === 1 ? "" : "s"}`}>{p.newMessages}</span>}
              </>
            ),
            body: (
              <>
                <span className="ar-timed-meta">
                  <PersonAvatar person={p.seller} size={36} fontSize={14} />
                  <span>{p.seller?.name}</span>
                  <StatusBadge order={p} audience="student" />
                  <LowHoursBadge order={p} />
                </span>
                <span className="row-wrap" style={{ gap: 8 }}>
                  <Link href={`/orders/${p.id}`} className="btn btn-sm btn-primary">Open Package</Link>
                  {finishPhase(p) === "WORKING" && <button className="btn btn-sm" disabled={hoursSummary(p).left < 30} onClick={() => setBooking(p)}>Book a Call</button>}
                  <Link href={`/orders/${p.id}#messages`} className="btn btn-sm">Message</Link>
                  {showLowHours(p) && <button className="btn btn-sm" onClick={() => setAdding({ order: p })}>Add Hours</button>}
                </span>
              </>
            ),
            sheet: <PackageSheet p={p} />,
          }))}
        />
      </section>

      {calls.length > 1 && (
        <section aria-label="Coming up">
          <AreaHead title="Coming Up" href="/calendar" link="Calendar" />
          <AttentionList
            lines={calls.slice(0, 5).map((c) => ({
              key: c.id,
              tone: "",
              title: <b>{c.withName} · {Math.round((new Date(c.endTime).getTime() - new Date(c.startTime).getTime()) / 60_000)} min</b>,
              sub: `${fmtWhen(c.startTime)} · ${c.kind === "INTRO" ? "Free intro call" : c.title}`,
              actions: <Link href={`/calls/${c.id}`} className="btn btn-sm">Call Page</Link>,
            }))}
          />
        </section>
      )}

      {packages !== null && (all.length > 0 || (credit ?? 0) > 0) && (
        <NumbersBand
          title="Every Hour Is Logged"
          lines={[
            ...(all.length > 0 ? [{ label: "Hours Used So Far", value: String(Math.round(usedMinutes / 6) / 10) }, { label: "Active Packages", value: String(active.length) }] : []),
            ...(credit !== null && credit > 0 ? [{ label: "MentorsMD Credit", value: money(credit) }] : []),
          ]}
          note={
            credit !== null && credit > 0 ? (
              <>
                <span>Credit is used automatically at checkout, with any mentor. It never expires.</span>
                <Link href="/credit" className="link">Credit History</Link>
              </>
            ) : undefined
          }
        />
      )}

      {booking && (
        <BookCallModal
          open
          onClose={() => setBooking(null)}
          mentorId={booking.sellerId}
          mentorName={booking.seller?.name}
          mentorPhotoUrl={booking.seller?.photoUrl}
          orderId={booking.id}
          minutesLeft={hoursSummary(booking).left}
          onBooked={() => {
            notifyPackagesChanged();
            load();
          }}
        />
      )}
      {adding && <AddHoursModal open onClose={() => setAdding(null)} order={adding.order} initialHours={adding.hours} />}
    </div>
  );
}
