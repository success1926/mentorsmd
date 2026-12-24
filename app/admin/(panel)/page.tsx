import Link from "next/link";
import { redirect } from "next/navigation";
import { Prisma } from "@prisma/client";
// Demo accounts are left out (lib/demo.ts).
import { realOnly as prisma } from "@/lib/realOnly";
import { currentAdmin } from "@/lib/adminTeam";
import { can, type AdminPermission } from "@/lib/adminPermissions";
import { firstAdminPage } from "@/lib/adminNav";
import { NEEDS_ADMIN } from "@/lib/callOutcomes";
import { LEAD_KIND_LABEL } from "@/lib/leadOptions";
import { money } from "@/lib/options";
import { EmptyState } from "@/components/ui";
import { addDays, dayInZone, fmtDayLabel, zonedToUtc } from "@/lib/tz";
import { AreaHead, AttentionList, NumbersBand } from "@/components/AreaHome";
import { firstName, fmtDateTime } from "@/lib/format";
import { unpaidValueCents } from "@/lib/payoutRules";

export const metadata = { title: "Overview" };
export const dynamic = "force-dynamic";

// The page is built on the server, so times are shown in the team's own
// zone (US Eastern, with its abbreviation) rather than the server's.
const fmtWhen = (d: Date) => fmtDateTime(d, { timeZone: "America/New_York", zone: true });
const plural = (n: number, one: string, many = `${one}s`) => (n === 1 ? one : many);

// Admin -> Overview: the first screen after logging in. A greeting, what
// needs attention (only rows with something waiting), a few numbers at a
// glance and the latest activity, each linking to its page. Only the areas
// the admin's role includes are counted and shown. Someone whose role
// doesn't include the Overview lands on their first page instead.
export default async function AdminOverviewPage() {
  const admin = await currentAdmin();
  if (!admin) return null; // the layout already shows "Admin access required"
  if (!can(admin, "overview")) {
    const first = firstAdminPage(admin);
    if (first && first !== "/admin") redirect(first);
    return (
      <div className="page">
        <div className="alert alert-blue">Your role doesn&apos;t include any part of Admin yet. Ask the Owner.</div>
      </div>
    );
  }

  const now = Date.now();
  const weekAgo = new Date(now - 7 * 86400_000);
  const sixtyDaysAgo = new Date(now - 60 * 86400_000);
  // 30 days counting today, from midnight Eastern (so the chart's first bar is a whole day).
  const tz = "America/New_York";
  const today = dayInZone(new Date(now), tz);
  const firstDay = addDays(today, -29);
  const thirtyDaysAgo = zonedToUtc(firstDay, "00:00", tz);
  const monthStart = zonedToUtc(`${today.slice(0, 7)}-01`, "00:00", tz);
  const paidStatuses = ["IN_ESCROW", "COMPLETED", "RELEASED", "REFUNDED"] as const;
  // Each query runs only if the role includes its area (null otherwise),
  // and a failure (say, a table not set up yet) shows as nothing rather
  // than breaking the page.
  const when = <T,>(perm: AdminPermission | AdminPermission[], q: () => Promise<T>): Promise<T | null> =>
    can(admin, perm)
      ? q().catch((err) => {
          console.error("Overview query failed:", err);
          return null;
        })
      : Promise.resolve(null);

  const [
    disputes, flags, highFlags, applications, contacts, waitlist, undecidedCalls, failedPayouts, giftsToReview, drafts, consents,
    sales, held, newStudents, newMentors, recentLeads, recentApps, recentOrders, monthOrders, visitDays, searches,
  ] = await Promise.all([
    when("disputes", () => prisma.order.count({ where: { disputed: true, disputeResolvedAt: null, status: { in: ["IN_ESCROW", "COMPLETED"] } } })),
    when("flags", () => prisma.flag.count({ where: { status: "OPEN" } })),
    when("flags", () => prisma.flag.count({ where: { status: "OPEN", severity: { gte: 3 } } })),
    when("applications", () => prisma.mentorApplication.count({ where: { status: "PENDING" } })),
    when("leads", () => prisma.lead.count({ where: { kind: "CONTACT", status: "NEW" } })),
    when("leads", () => prisma.lead.count({ where: { kind: "WAITLIST", status: "NEW" } })),
    // Past calls the site couldn't decide (nobody joined, or unclear), as listed in Calls. Free intro calls have no package and nothing to decide.
    when("calls", () => prisma.callBooking.count({ where: { outcome: { in: [...NEEDS_ADMIN] }, orderId: { not: null }, status: { not: "CANCELLED" }, endTime: { gte: sixtyDaysAgo, lt: new Date(now) } } })),
    when("orders", () => prisma.mentorPayout.count({ where: { status: "FAILED" } })),
    when("orders", () => prisma.gift.count({ where: { status: "NEEDS_REVIEW" } })),
    // Pages with a saved draft that differs from the live page (publishing or discarding clears the draft).
    when("website", async () => {
      const rows = await prisma.siteContent.findMany({ where: { draft: { not: Prisma.DbNull } }, select: { draft: true, live: true } });
      return rows.filter((r) => JSON.stringify(r.draft) !== JSON.stringify(r.live)).length;
    }),
    when("minors", () => prisma.user.count({ where: { minorStatus: "PENDING" } })),
    when("orders", () =>
      prisma.order.aggregate({
        where: { status: { in: [...paidStatuses] }, OR: [{ paidAt: { gte: monthStart } }, { paidAt: null, createdAt: { gte: monthStart } }] },
        _count: true,
        _sum: { amount: true },
      })
    ),
    // Worked out the same way as "Not Yet Paid Out" in Insights and Orders.
    when("orders", async () => {
      const open = await prisma.order.findMany({
        where: { status: { in: ["IN_ESCROW", "COMPLETED"] } },
        select: {
          kind: true, status: true, rateCents: true, minutesPurchased: true, unusedMinutesPaid: true,
          hourEntries: { select: { minutes: true, voidedAt: true, payoutId: true } },
          creditEntries: { where: { reason: "DISPUTE_REFUND" }, select: { amountCents: true } },
        },
        take: 20_000,
      });
      return open.reduce((sum, o) => sum + unpaidValueCents({ ...o, refundedCreditCents: o.creditEntries.reduce((x, c) => x + c.amountCents, 0) }), 0);
    }),
    when("people", () => prisma.user.count({ where: { role: "BUYER", createdAt: { gte: weekAgo } } })),
    when(["people", "mentors"], () => prisma.user.count({ where: { role: "SELLER", createdAt: { gte: weekAgo } } })),
    when("leads", () => prisma.lead.findMany({ orderBy: { createdAt: "desc" }, take: 8, select: { id: true, kind: true, name: true, email: true, status: true, createdAt: true } })),
    when("applications", () => prisma.mentorApplication.findMany({ orderBy: { createdAt: "desc" }, take: 8, select: { id: true, name: true, status: true, createdAt: true } })),
    when("orders", () =>
      prisma.order.findMany({
        where: { status: { in: [...paidStatuses] } },
        orderBy: { createdAt: "desc" },
        take: 8,
        select: { id: true, amount: true, packageTitle: true, createdAt: true, paidAt: true, gig: { select: { title: true } }, buyer: { select: { name: true } }, seller: { select: { name: true } } },
      })
    ),
    // For the two charts and the search list (all cheap, read-only).
    when("orders", () =>
      prisma.order.findMany({
        where: { status: { in: [...paidStatuses] }, OR: [{ paidAt: { gte: monthStart } }, { paidAt: null, createdAt: { gte: monthStart } }] },
        select: { amount: true, paidAt: true, createdAt: true },
        take: 5000,
      })
    ),
    // Different visitors on each of the last 30 days (Eastern time).
    when("insights", () =>
      prisma.$queryRaw<{ day: string; n: number }[]>`
        SELECT to_char("createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'America/New_York', 'YYYY-MM-DD') AS day,
               COUNT(DISTINCT COALESCE("visitorId", "userId", "id"))::int AS n
        FROM "ActivityEvent" WHERE "kind" = 'VISIT' AND "createdAt" >= ${thirtyDaysAgo}
          AND COALESCE("userId", '') NOT LIKE 'demo\\_%' GROUP BY 1`
    ),
    when("insights", () =>
      prisma.activityEvent.groupBy({
        by: ["query"],
        where: { kind: "SEARCH", createdAt: { gte: thirtyDaysAgo }, query: { not: null } },
        _count: { query: true },
        orderBy: { _count: { query: "desc" } },
        take: 6,
      })
    ),
  ]);

  // What needs someone's attention, most important first. Rows with
  // nothing waiting are left out.
  const leadsHref = (tab: string, id?: string) => `/admin/leads?tab=${tab}${id ? `&open=${id}` : ""}`;
  const appsHref = (id?: string) => (can(admin, "leads") ? leadsHref("APPLICATION", id) : "/admin/applications");
  type Todo = { count: number; label: string; href: string; tone?: "danger" | "warn" | "pink" };
  const todo = ([
    { count: disputes ?? 0, label: `Open ${plural(disputes ?? 0, "dispute")}`, href: "/admin/disputes#disputes", tone: "danger" },
    { count: flags ?? 0, label: `Open ${plural(flags ?? 0, "flag")}${highFlags ? ` (${highFlags} high)` : ""}`, href: "/admin/disputes#flags", tone: "warn" },
    { count: failedPayouts ?? 0, label: `Failed ${plural(failedPayouts ?? 0, "payout")} to retry`, href: "/admin/orders", tone: "danger" },
    { count: undecidedCalls ?? 0, label: `Past ${plural(undecidedCalls ?? 0, "call")} waiting for your decision`, href: "/admin/calls" },
    { count: consents ?? 0, label: `Under-18 ${plural(consents ?? 0, "student")} waiting for parent consent`, href: "/admin/minors", tone: "pink" },
    { count: applications ?? 0, label: `New mentor ${plural(applications ?? 0, "application")}`, href: appsHref() },
    { count: contacts ?? 0, label: `New contact ${plural(contacts ?? 0, "message")}`, href: leadsHref("CONTACT") },
    { count: waitlist ?? 0, label: `New waitlist ${plural(waitlist ?? 0, "signup")}`, href: leadsHref("WAITLIST") },
    { count: giftsToReview ?? 0, label: `Parent ${plural(giftsToReview ?? 0, "gift")} needing a look`, href: "/admin/orders" },
    { count: drafts ?? 0, label: `Website ${plural(drafts ?? 0, "page")} with unpublished changes`, href: "/admin/website" },
  ] as Todo[]).filter((t) => t.count > 0);

  // Latest activity: newest leads, applications and paid packages together.
  const activity = [
    ...(recentLeads ?? []).map((l) => ({
      key: `lead-${l.id}`,
      at: l.createdAt,
      title: l.name || l.email,
      sub: LEAD_KIND_LABEL[l.kind as keyof typeof LEAD_KIND_LABEL] ?? "Lead",
      isNew: l.status === "NEW",
      href: leadsHref(l.kind, l.id),
    })),
    ...(recentApps ?? []).map((a) => ({
      key: `app-${a.id}`,
      at: a.createdAt,
      title: a.name,
      sub: "Mentor Application",
      isNew: a.status === "PENDING",
      href: appsHref(a.id),
    })),
    ...(recentOrders ?? []).map((o) => ({
      key: `order-${o.id}`,
      at: o.paidAt ?? o.createdAt,
      title: o.packageTitle || o.gig.title,
      sub: `${o.buyer.name} (student) with ${o.seller.name} (mentor) · ${money(o.amount)}`,
      isNew: false,
      href: `/orders/${o.id}`,
    })),
  ]
    .sort((a, b) => b.at.getTime() - a.at.getTime())
    .slice(0, 8);

  const glance: { label: string; value: string; note?: string; still?: boolean }[] = [];
  if (sales) glance.push({ label: "Package Sales This Month", value: money(sales._sum.amount ?? 0), note: `${sales._count} ${plural(sales._count, "package")}` });
  if (held !== null) glance.push({ label: "Held for Mentors", value: money(held), note: "Not Paid Out Yet" });
  if (newStudents !== null) glance.push({ label: "New Students", value: String(newStudents), note: "Last 7 days" });
  if (newMentors !== null) glance.push({ label: "New Mentors", value: String(newMentors), note: "Last 7 days" });
  glance.push({ label: "Your Role", value: admin.roleName, still: true });

  // Sales for each day of this month so far (Eastern), and visitors for the last 30 days.
  const perDay = (days: string[], sums: Map<string, number>) => days.map((d) => ({ day: d, value: sums.get(d) ?? 0 }));
  const range = (from: string, to: string) => {
    const out: string[] = [];
    for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
    return out;
  };
  const salesSums = new Map<string, number>();
  for (const o of monthOrders ?? []) {
    const d = dayInZone(o.paidAt ?? o.createdAt, tz);
    salesSums.set(d, (salesSums.get(d) ?? 0) + o.amount);
  }
  const salesBars = perDay(range(`${today.slice(0, 7)}-01`, today), salesSums);
  const visitBars = perDay(range(firstDay, today), new Map((visitDays ?? []).map((v) => [v.day, Number(v.n)])));
  // "Visits": someone seen on more than one day counts once per day.
  const visitTotal = visitBars.reduce((sum, v) => sum + v.value, 0);
  const topSearches = (searches ?? []).filter((q) => q.query?.trim()).slice(0, 5);

  // Shortcuts to the most common jobs, each only if the role includes it.
  const quick = [
    { label: "Invite a Mentor", href: "/admin/mentors", perm: "mentors" },
    { label: "Edit the Website", href: "/admin/website", perm: "website" },
    { label: "Open Leads", href: "/admin/leads", perm: "leads" },
  ].filter((q) => can(admin, q.perm as AdminPermission));
  const showActivity = can(admin, ["leads", "applications", "orders"]);
  const first = firstName(admin.name);

  return (
    <div className="page ar-home">
      <section className="ar-painted is-plum ar-cc">
        <div className="ar-cc-head">
          <div>
            <h1>Overview</h1>
            <p>{first ? `Hi, ${first}. ` : ""}What needs attention right now. Everything else is in the menu.</p>
          </div>
          <div className="row-wrap">
            {quick.map((q) => (
              <Link key={q.href} href={q.href} className="btn btn-sm">{q.label}</Link>
            ))}
            <a href="/" target="_blank" rel="noopener noreferrer" className="btn btn-sm">
              View the Website <span aria-hidden="true">↗</span>
            </a>
          </div>
        </div>
        <div className="ar-cc-grid">
          {sales && monthOrders && (
            <section className="card">
              <span className="ar-cc-k">Sales This Month</span>
              <div className="ar-cc-big">{money(sales._sum.amount ?? 0)}</div>
              <Bars bars={salesBars} label="Sales by day this month" fmt={(v) => money(v)} />
            </section>
          )}
          {visitDays && (
            <section className="card">
              <span className="ar-cc-k">Visits, Last 30 Days</span>
              <div className="ar-cc-big">{visitTotal.toLocaleString("en-US")}</div>
              <Bars bars={visitBars} label="Visitors by day, last 30 days" fmt={(v) => `${v} ${plural(v, "visitor")}`} />
            </section>
          )}
          {searches && (
            <section className="card">
              <div className="between" style={{ marginBottom: 12 }}>
                <h2 className="adm-card-title" style={{ margin: 0 }}>Top Searches</h2>
                <Link href="/admin/insights" className="link">Insights <span aria-hidden="true">→</span></Link>
              </div>
              {topSearches.length === 0 && <span className="text-muted">No searches typed in the last 30 days.</span>}
              {topSearches.map((q) => (
                <div key={q.query} className="ar-hbar">
                  <span>{q.query}</span>
                  <div aria-hidden="true"><i style={{ width: `${(q._count.query / topSearches[0]._count.query) * 100}%` }} /></div>
                  <span>{q._count.query}</span>
                </div>
              ))}
            </section>
          )}
          <section className="card">
            <h2 className="adm-card-title" style={{ marginBottom: 12 }}>Waiting on You</h2>
            {todo.length === 0 ? (
              <span className="text-muted">All caught up.</span>
            ) : (
              todo.slice(0, 4).map((t) => (
                <Link key={t.label} href={t.href} className="ar-wait">
                  <span>{t.label}</span>
                  <b>{t.count}</b>
                </Link>
              ))
            )}
          </section>
        </div>
      </section>

      <section aria-label="Needs attention">
        <AreaHead title="Needs Attention" />
        {todo.length === 0 ? (
          <div className="ar-empty">All caught up. Nothing is waiting for you.</div>
        ) : (
          <AttentionList
            lines={todo.map((t) => ({
              key: t.label,
              tone: t.tone ?? "",
              title: <><b>{t.count}</b> {t.label}</>,
              actions: <Link href={t.href} className={`btn btn-sm${t.tone === "danger" ? " btn-primary" : ""}`} aria-label={`Open: ${t.label}`}>Open</Link>,
            }))}
          />
        )}
      </section>

      <NumbersBand title="At a Glance" lines={glance} />

      {showActivity && (
        <section aria-label="Latest activity">
          <AreaHead title="Latest Activity" href={can(admin, "actionlog") ? "/admin/action-log" : undefined} link="Action Log" />
          {activity.length === 0 ? (
            <EmptyState>Nothing here yet. New leads, applications and packages show up here.</EmptyState>
          ) : (
            <ul className="ar-feed">
              {activity.map((a) => (
                <li key={a.key}>
                  <Link href={a.href}>
                    <time dateTime={a.at.toISOString()} style={{ whiteSpace: "nowrap" }}>{fmtWhen(a.at)}</time>
                    <span>
                      <b>{a.title}</b>
                      <small>{a.sub}</small>
                    </span>
                    {a.isNew && <span className="badge badge-brand">New</span>}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}

// A small bar chart: one bar per day, with the value on hover.
function Bars({ bars, label, fmt }: { bars: { day: string; value: number }[]; label: string; fmt: (v: number) => string }) {
  const max = Math.max(1, ...bars.map((b) => b.value));
  const day = (d: string) => fmtDayLabel(d, { month: "short", day: "numeric" });
  return (
    <>
      <div className="ar-bars" role="img" aria-label={`${label}: ${bars.filter((b) => b.value > 0).map((b) => `${day(b.day)} ${fmt(b.value)}`).join(", ") || "none yet"}`}>
        {bars.map((b) => (
          <i key={b.day} title={`${day(b.day)}: ${fmt(b.value)}`} style={{ "--h": `${(b.value / max) * 100}%` } as React.CSSProperties} />
        ))}
      </div>
      <div className="ar-axis">
        <span>{bars.length > 0 && day(bars[0].day)}</span>
        {bars.length > 1 && <span>{day(bars[bars.length - 1].day)}</span>}
      </div>
    </>
  );
}
