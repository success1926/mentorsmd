"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { LoadFailed } from "@/components/LoadFailed";
import { useSession } from "next-auth/react";
import { Icon, ICONS, LoadingBlock, MinorBadge, PersonAvatar, StatusBadge } from "@/components/ui";
import { fmtDateTime, firstName, money } from "@/lib/format";
import { LowHoursBadge, showLowHours } from "@/components/Packages";
import { AreaHead, AreaHero, AttentionList, NextCallCard, NumbersBand, PackageSheet, TimedList } from "@/components/AreaHome";
import { UpcomingCalls } from "@/components/UpcomingCalls";
import { PreviewProfileButton } from "@/components/MentorShell";
import { OfferGuideButton } from "@/components/OfferGuide";
import { finishPhase } from "@/lib/finishing";
import { hoursSummary, shortHours } from "@/lib/hours";
import { PLATFORM_FEE_PERCENT } from "@/lib/fee";
import { payoutDayLabel } from "@/lib/payoutRules";
import { StudentDashboard } from "./StudentDashboard";

export default function DashboardPage() {
  const { data: session, status } = useSession();
  const user = session?.user as any;
  if (status === "loading") return <div className="page"><LoadingBlock lines={3} cards={2} /></div>;
  if (user?.role === "BUYER") return <StudentDashboard name={user.name || ""} viewerId={user.id} />;
  return <MentorDashboard />;
}

const DAY = 24 * 3600_000;

type Attn = { key: string; tone: "" | "warn" | "danger" | "ok"; title: string; sub?: string; href: string; cta: string };

// Mentor home (painted look Dec 2026; components/AreaHome.tsx): the greeting
// with the next call, "Finish Your Profile" (only while it's incomplete),
// Needs Your Attention, the active students, earnings and this week's calls.
function MentorDashboard() {
  const { data: session, status } = useSession();
  const role = (session?.user as any)?.role;
  const first = firstName(session?.user?.name);
  // Everything on this page comes from one request (/api/dashboard/summary).
  const [data, setData] = useState<any>(null);
  const [tries, setTries] = useState(0); // "Try Again" adds one

  useEffect(() => {
    if (role !== "SELLER") return;
    setData(null);
    fetch("/api/dashboard/summary")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setData(d || { failed: true }))
      .catch(() => setData({ failed: true }));
  }, [role, tries]);

  if (status === "loading") return <div className="page"><LoadingBlock lines={3} cards={2} /></div>;
  if (role !== "SELLER") {
    return (
      <div className="page-narrow">
        <div className="alert">The dashboard is for mentor and student accounts. <Link href="/" className="link">Go home</Link></div>
      </div>
    );
  }

  // Nothing below is known, so don't show "all caught up" or empty lists.
  if (data?.failed) return <div className="page"><LoadFailed text="Couldn't load your home page." onRetry={() => setTries((n) => n + 1)} /></div>;

  const now = Date.now();
  const profile = data?.profile;
  const earnings = data?.earnings;
  const packages: any[] | null = data ? data.packages || [] : null;
  const calls: any[] | null = data ? data.upcoming || [] : null;
  const activePkgs = (packages || []).filter((p) => ["WORKING", "AWAITING_STUDENT", "DISPUTED"].includes(finishPhase(p)));
  const progress = profile?.progress as { sections: any[]; done: number; total: number; complete: boolean } | undefined;
  const missing = (progress?.sections || []).filter((s) => !s.done);

  const attn: Attn[] = [];
  if (data?.payouts && !data.payouts.connected) attn.push({ key: "payouts", tone: "danger", title: "Connect Payouts", sub: "Students can't buy from you until your bank account is connected.", href: "/dashboard/payouts", cta: "Connect" });
  if (profile && !profile.hasAvailability && data?.offers?.hasCallOffer) attn.push({ key: "cal", tone: "warn", title: "Set Your Call Hours", sub: "So students can book the calls in your packages.", href: "/dashboard/availability#call-hours", cta: "Set Hours" });
  // Students waiting on a reply (the last message in the thread is theirs).
  for (const c of data?.waiting || []) {
    const hours = Math.max(1, Math.round((now - new Date(c.lastAt).getTime()) / 3600_000));
    attn.push({ key: `m${c.conversationId}`, tone: "danger", title: `Reply to ${firstName(c.studentName) || "Your Student"}`, sub: `Waiting ${hours < 48 ? `${hours} h` : `${Math.round(hours / 24)} days`}`, href: `/messages/${c.conversationId}`, cta: "Reply" });
  }
  for (const p of activePkgs) {
    const who = firstName(p.buyer?.name) || "Student";
    if (p.disputed) attn.push({ key: `pd${p.id}`, tone: "danger", title: `${who} opened a dispute`, sub: p.title, href: `/orders/${p.id}`, cta: "View" });
    else if (finishPhase(p) === "WORKING" && p.lastRequestNote && (p.lastCallUsedAt || p.lastRevisionUsedAt)) attn.push({ key: `pl${p.id}`, tone: "warn", title: `${who} asked for ${p.lastCallUsedAt ? "one last call" : "one last revision"}`, sub: p.title, href: `/orders/${p.id}`, cta: "Open" });
    else if (showLowHours(p)) attn.push({ key: `pw${p.id}`, tone: "warn", title: `${who} has ${shortHours(hoursSummary(p).left)} left`, sub: `Suggest a top-up or a final call · ${p.title}`, href: `/orders/${p.id}`, cta: "Open Package" });
    const next = hoursSummary(p).upcoming[0];
    if (next && new Date(next.startTime).getTime() - now < DAY) attn.push({ key: `pc${next.id}`, tone: "ok", title: `Call with ${who}`, sub: fmtDateTime(next.startTime), href: `/orders/${p.id}`, cta: "Open" });
  }

  const today = new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
  const listing = data?.profile ? (profile.listed ? "Your profile is listed" : "Your profile is hidden") : "";

  return (
    <div className="page ar-home">
      <AreaHero
        tone="plum"
        title={`Welcome Back${first ? `, ${first}` : ""}`}
        sub={listing ? `${today} · ${listing}` : today}
        actions={profile && <PreviewProfileButton mentorId={profile.id} className="btn" />}
        side={
          <NextCallCard
            call={calls?.[0] || null}
            calendarHref="/dashboard/availability"
            empty={
              data === null ? (
                <LoadingBlock title={false} lines={2} />
              ) : (
                <>
                  <span className="ar-next-t">No calls this week</span>
                  <span className="ar-next-d">Calls students book in the next 7 days show here.</span>
                  <div className="row-wrap"><Link href="/dashboard/availability" className="btn btn-sm btn-primary">Calendar</Link></div>
                </>
              )
            }
          />
        }
      />

      {progress && !progress.complete && (
        <div className="stack" style={{ gap: 12 }}>
          <section className="setup" aria-label="Finish your profile">
            <div className="setup-panel">
              <p className="setup-title">Get Set Up</p>
              <p className="setup-count"><b>{progress.done}</b> of {progress.total} steps done</p>
              <div className="progress-track" role="progressbar" aria-label="Profile steps done" aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.done}>
                <div style={{ width: `${Math.round((progress.done / progress.total) * 100)}%` }} />
              </div>
              <p className="setup-next">Next: {missing[0]?.label || "Finish Your Profile"}</p>
              <Link href={missing[0]?.href || "/dashboard/profile"} className="btn">Continue</Link>
            </div>
            <ol className="setup-list">
              {progress.sections.map((s) => (
                <li key={s.key || s.label} className={s.done ? "is-done" : s === missing[0] ? "is-next" : ""}>
                  <Link href={s.href || "/dashboard/profile"}>
                    <span className="setup-mark" aria-hidden="true">{s.done ? "✓" : ""}</span>
                    <span className="grow">{s.label}</span>
                    <span className="setup-state">{s.done ? "Done" : "To Do"}</span>
                  </Link>
                </li>
              ))}
            </ol>
          </section>
          {profile?.listed ? (
            <div className="hidden-note">
              <Icon d={ICONS.alert} size={16} />
              {missing.some((s) => s.key !== "offers") ? <span><b>Your profile is on Browse.</b> Students can find you now. Finish the steps above to help them choose you.</span> : <span><b>Every mentor now offers single hours plus at least 2 packages</b> (an hour pack and a bigger package). You&apos;re still on Browse while you add yours.</span>}
            </div>
          ) : (
            <div className="hidden-note">
              <Icon d={ICONS.alert} size={16} />
              <span><b>Your profile is hidden from Browse until it&apos;s complete.</b> Students can&apos;t find you or buy from you yet.</span>
            </div>
          )}
        </div>
      )}

      <section aria-label="Needs your attention">
        <AreaHead title="Needs Your Attention" note={attn.length > 0 && <span className="text-muted small">{attn.length} {attn.length === 1 ? "thing" : "things"}</span>} />
        {data === null ? (
          <LoadingBlock title={false} lines={2} />
        ) : attn.length === 0 ? (
          <div className="ar-empty">You&apos;re all caught up.</div>
        ) : (
          <AttentionList
            lines={attn.map((a) => ({
              key: a.key,
              tone: a.tone,
              title: <b>{a.title}</b>,
              sub: a.sub,
              actions: <Link href={a.href} className={`btn btn-sm${a.tone === "danger" ? " btn-primary" : ""}`}>{a.cta}</Link>,
            }))}
          />
        )}
      </section>

      <section aria-label="Your students">
        <AreaHead title="Your Students" href="/dashboard/students" link={activePkgs.length ? `All ${activePkgs.length}` : "All Packages"} />
        {packages === null && <LoadingBlock title={false} lines={2} />}
        {packages !== null && activePkgs.length === 0 && <div className="ar-empty">No active packages right now.</div>}
        <TimedList
          label="Your students"
          rows={activePkgs.slice(0, 5).map((p) => ({
            key: p.id,
            title: (
              <>
                {p.buyer?.name || "Student"}
                {p.newMessages > 0 && <span className="count-badge" aria-label={`${p.newMessages} new message${p.newMessages === 1 ? "" : "s"}`}>{p.newMessages}</span>}
              </>
            ),
            body: (
              <>
                <span className="ar-timed-meta">
                  <PersonAvatar person={p.buyer} size={36} fontSize={14} />
                  <span>{p.title}</span>
                  <MinorBadge person={p.buyer} />
                  <StatusBadge order={p} audience="mentor" />
                  <LowHoursBadge order={p} />
                </span>
                <span><Link href={`/orders/${p.id}`} className="btn btn-sm btn-primary">Open Package</Link></span>
              </>
            ),
            sheet: <PackageSheet p={p} />,
          }))}
        />
      </section>

      <NumbersBand
        title="Your Month"
        lines={[
          { label: "Earned, Not Yet Paid", value: earnings ? money(earnings.unpaidCents) : "…", note: earnings?.heldCents > 0 ? `+ ${money(earnings.heldCents)} held by a dispute` : undefined },
          { label: "Next Payout", value: earnings ? payoutDayLabel(earnings.nextPayoutDay) : "…", still: true, note: earnings && !earnings.payoutsConnected ? "Connect payouts to be paid." : undefined },
          { label: "Active Packages", value: packages ? String(activePkgs.length) : "…" },
          ...(profile?.hourlyRateCents ? [{ label: "Your Rate", value: `${money(profile.hourlyRateCents)}/hr`, still: true }] : []),
        ]}
        note={
          <>
            <span>You earn {100 - PLATFORM_FEE_PERCENT}% of each hour, paid on the 24th of each month.</span>
            <Link href="/dashboard/payouts" className="link">Payouts</Link>
            <Link href="/dashboard/packages" className="link">Rates &amp; Packages</Link>
            <OfferGuideButton rateCents={profile?.hourlyRateCents} className="btn-link btn-link-inline">Offer Guide</OfferGuideButton>
          </>
        }
      />

      <section aria-label="This week's calls">
        <AreaHead title="This Week's Calls" href="/dashboard/availability" link="Calendar" />
        {calls !== null && calls.length === 0 ? <div className="ar-empty">No calls in the next 7 days.</div> : <UpcomingCalls calls={calls} days={7} />}
      </section>
    </div>
  );
}
