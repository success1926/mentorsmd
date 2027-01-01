"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { PeopleTabs } from "@/components/admin/AdminTabs";
import { EmptyState, LoadingBlock, StatusBadge, tintFor, initialsOf } from "@/components/ui";
import { Modal } from "@/components/Modal";
import { SEVERITY, kindLabel } from "@/components/admin/Flags";
import { BEST_FOR, SCHOOL_TYPES, STAGES, labelFor, money, ownSchoolLabel, usesOwnSchool } from "@/lib/options";
import { CREDIT_REASON_LABEL } from "@/lib/hours";
import { useAdminCan } from "@/components/admin/AdminShell";
import { useConfirm } from "@/components/ConfirmDialog";
import { fmtDay } from "@/lib/format";
import { LoadFailed } from "@/components/LoadFailed";

// Admin -> People: mentors and students, with pause / remove / restore,
// health badges and "View", which opens the person's details in a panel
// from the right (PersonDrawer).

export function People() {
  // Mentors or students, from the tabs (?role=BUYER for students). The
  // admin search box links here with ?q=<email>&view=<id> to open one person.
  const sp = useSearchParams();
  const role = sp?.get("role") === "BUYER" ? "BUYER" : "SELLER";
  const [q, setQ] = useState(() => sp?.get("q") || "");
  const [users, setUsers] = useState<any[] | null>(null);
  const [counts, setCounts] = useState<{ mentors: number; students: number } | null>(null);
  const [viewing, setViewing] = useState<string | null>(() => sp?.get("view") || null);

  const [failed, setFailed] = useState(false);
  const router = useRouter();

  // Only the newest search counts, so a slow older answer can't replace it.
  const latest = useRef(0);
  const load = useCallback(() => {
    const n = ++latest.current;
    setFailed(false);
    const params = new URLSearchParams({ role });
    if (q.trim()) params.set("q", q.trim());
    fetch(`/api/admin/users?${params}`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => {
        if (n !== latest.current) return;
        setUsers(d.users || []);
        setCounts(d.counts || null);
      })
      .catch(() => n === latest.current && setFailed(true));
  }, [role, q]);

  useEffect(() => {
    const t = setTimeout(load, 250); // small debounce while typing
    return () => clearTimeout(t);
  }, [load]);

  const { ask, notify, dialog } = useConfirm();

  // Mentors only: everyone, on Browse, or not (which is where Publish is).
  const [show, setShow] = useState<"all" | "listed" | "hidden">("all");
  const shown = role === "SELLER" && show !== "all" ? users?.filter((u) => !!u.listing?.listed === (show === "listed")) : users;

  // Sends the change; returns an error message for the pop-up, or nothing.
  async function send(u: any, action: string, reason?: string, both = false): Promise<string | void> {
    const res = await fetch(`/api/admin/users/${u.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, reason, both }),
    }).catch(() => Response.error());
    const d = await res.json().catch(() => ({}));
    if (!res.ok) return d.error || "Couldn't update";
    load();
    router.refresh(); // the counts in the menu
    if (action === "remove" && d.activeOrders > 0) {
      setTimeout(() => notify("Removed", `${u.name} has ${d.activeOrders} active order${d.activeOrders === 1 ? "" : "s"}. Open each one to refund or release it.`), 0);
    }
  }

  async function act(u: any, action: string) {
    // Someone with both a student and a mentor side: "remove" closes this side
    // only, "block" closes both.
    const twoSided = !!u.linkedUser && !u.linkedUser.removedByAdmin;
    const [side, otherSide] = u.role === "SELLER" ? ["Mentor", "student"] : ["Student", "mentor"];
    if (action === "remove" || action === "block") {
      const both = action === "block";
      await ask({
        title: both ? `Block ${u.name} Completely?` : twoSided ? `Remove ${u.name}'s ${side} Side?` : `Remove ${u.name}?`,
        body: both
          ? "Both their student and mentor sides are closed and they can't log in. You can restore each side later."
          : twoSided
            ? `Only their ${side.toLowerCase()} side is closed. They can still log in and use their ${otherSide} side.`
            : "They'll be hidden from the site and can't log in. You can restore them later.",
        reason: { label: "Reason (Kept on Record)", required: true },
        typeToConfirm: u.name,
        confirmLabel: both ? "Block Person" : twoSided ? `Remove ${side} Side` : "Remove",
        danger: true,
        run: (reason) => send(u, "remove", reason, both),
      });
    } else if (action === "pause") {
      await ask({
        title: `Pause ${u.name} Pending Review?`,
        body: `${u.role === "SELLER" ? "They'll be hidden from search and can't unpause themselves." : "They won't be able to send messages."} They get an email.`,
        reason: { label: "Reason (Kept on Record, Optional)" },
        confirmLabel: "Pause",
        run: (reason) => send(u, action, reason || undefined),
      });
    } else if (action === "publish" && u.listing.blockers.length) {
      await notify("Not Ready to Publish", `${u.name}'s profile still needs ${u.listing.blockers.join(", ")}.`);
    } else if (action === "publish") {
      const missing: string[] = u.listing.missing;
      await ask({
        title: `Publish ${u.name}'s Profile?`,
        body: [
          "Students will see it on Browse right away.",
          missing.length ? `Not finished yet: ${missing.join(", ")}. The mentor can still add ${missing.length === 1 ? "it" : "them"} later.` : "",
          u.payoutsConnected ? "" : "Payouts aren't set up, so students can't buy until the mentor does that.",
        ].filter(Boolean).join(" "),
        confirmLabel: "Publish",
        run: () => send(u, action),
      });
    } else if (action === "unpublish") {
      await ask({
        title: `Unpublish ${u.name}'s Profile?`,
        body: "It's hidden from Browse until the mentor finishes every section, or you publish it again. Packages students already bought carry on.",
        confirmLabel: "Unpublish",
        run: () => send(u, action),
      });
    } else {
      const err = await send(u, action);
      if (err) notify("Couldn't Update", err);
    }
  }
  return (
    <section className="stack-sm">
      <PeopleTabs role={role} counts={counts} />
      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        <input className="input grow" type="search" style={{ marginBottom: 0, flexBasis: 220 }} placeholder="Search by name or email" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search people" />
        {role === "SELLER" && (
          <select className="input" style={{ marginBottom: 0, width: "auto" }} value={show} onChange={(e) => setShow(e.target.value as typeof show)} aria-label="Show mentors">
            <option value="all">All Mentors</option>
            <option value="listed">On Browse</option>
            <option value="hidden">Not on Browse</option>
          </select>
        )}
        <a className="btn btn-sm" href={`/api/admin/users?${new URLSearchParams({ role, format: "csv", ...(q.trim() ? { q: q.trim() } : {}) })}`} download>Download CSV</a>
      </div>
      {failed && <LoadFailed onRetry={load} />}
      {users === null && !failed && <LoadingBlock lines={5} title={false} />}
      {users?.length === 0 &&
        (q.trim() ? (
          <EmptyState action={<button type="button" className="btn btn-sm" onClick={() => setQ("")}>Clear Search</button>}>
            No {role === "SELLER" ? "mentors" : "students"} match this search.
          </EmptyState>
        ) : (
          <EmptyState>Nothing here yet.</EmptyState>
        ))}
      {!!users?.length && shown?.length === 0 && (
        <EmptyState action={<button type="button" className="btn btn-sm" onClick={() => setShow("all")}>Show All Mentors</button>}>
          {show === "listed" ? "No mentors here are on Browse yet." : "Every mentor here is on Browse."}
        </EmptyState>
      )}
      {!!shown?.length && (
      <div className="card" style={{ padding: "4px 20px" }}>
        {shown.map((u) => (
            <div key={u.id} className="list-row" style={{ flexWrap: "wrap" }}>
              <div className="row grow" style={{ gap: 12, flexWrap: "nowrap", minWidth: 220 }}>
              {u.photoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={u.photoUrl} alt="" className="avatar" style={{ width: 40, height: 40, objectFit: "cover", flexShrink: 0 }} />
              ) : (
                <span className="avatar" style={{ width: 40, height: 40, fontSize: 15, flexShrink: 0, background: tintFor(u.id) }}>{initialsOf(u.name)}</span>
              )}
              <div className="grow stack-sm" style={{ gap: 2, minWidth: 0, overflowWrap: "anywhere" }}>
                <b style={{ fontSize: 15 }}>{u.name}</b>
                <span className="text-muted">
                  {u.email} · joined {fmtDay(u.createdAt)}
                  {role === "SELLER" ? ` · ${u._count.gigs} package${u._count.gigs === 1 ? "" : "s"} · ${u._count.sellerOrders} orders` : ` · ${u._count.buyerOrders} orders`}
                </span>
              </div>
              </div>
              {u.health && <span className={`badge ${u.health === "Good" ? "badge-success" : u.health === "Watch" ? "badge-warning" : "badge-danger"}`} title="Health: open, high-severity and upheld flags">{u.health}</span>}
              {u.flags?.openFlags > 0 && <span className="badge badge-warning">{u.flags.openFlags} Open Flag{u.flags.openFlags === 1 ? "" : "s"}</span>}
              {u.flags?.upheld90 > 0 && <span className="badge badge-danger">{u.flags.upheld90} Upheld (90 Days)</span>}
              {u.minorStatus && <span className="badge badge-warning" title={u.minorStatus === "CONSENTED" ? "Parent consent given" : "Waiting for parent consent"}>Under 18{u.minorStatus === "CONSENTED" ? "" : u.minorStatus === "PENDING" ? " · Consent Pending" : " · No Consent"}</span>}
              {u.linkedUser && <button type="button" className="badge badge-brand" style={{ border: 0, cursor: "pointer" }} onClick={() => setViewing(u.linkedUser.id)} aria-haspopup="dialog">Also a {u.linkedUser.role === "SELLER" ? "Mentor" : "Student"}{u.linkedUser.removedByAdmin ? " (Removed)" : ""}</button>}
              {role === "SELLER" && u.acceptsMinors === false && <span className="badge">18+ Students Only</span>}
              {u.safetyHoldAt && <span className="badge badge-danger">On Hold</span>}
              {u.profileStatus === "ACTIVE" && !u.safetyHoldAt && !u.listing && <span className="badge badge-success">Active</span>}
              {u.listing?.listed && <span className="badge badge-success">On Browse</span>}
              {u.listing && u.listing.done < u.listing.total && <span className="badge badge-warning" title={`Missing: ${u.listing.missing.join(", ")}`}>Profile {u.listing.done} of {u.listing.total}</span>}
              {u.listing && !u.listing.listed && u.profileStatus === "ACTIVE" && !u.safetyHoldAt && <span className="badge">Not on Browse</span>}
              {u.profileStatus === "PAUSED" && !u.safetyHoldAt && <span className="badge badge-warning">Paused</span>}
              {u.profileStatus === "REMOVED" && <span className="badge badge-danger">{u.removedByAdmin ? "Removed by Admin" : "Removed by Mentor"}</span>}
              {role === "SELLER" && !u.payoutsConnected && <span className="badge">No Payouts</span>}
              <div className="row-wrap" style={{ gap: 6 }}>
                <button type="button" className="btn btn-sm" onClick={() => setViewing(u.id)} aria-haspopup="dialog">View</button>
                {u.listing && !u.listing.listed && u.profileStatus === "ACTIVE" && !u.safetyHoldAt && (
                  <button className="btn btn-sm btn-primary" onClick={() => act(u, "publish")}>Publish</button>
                )}
                {u.listing?.listed && u.listing.publishedByAdmin && u.listing.done < u.listing.total && (
                  <button className="btn btn-sm" onClick={() => act(u, "unpublish")}>Unpublish</button>
                )}
                {u.profileStatus !== "REMOVED" && !u.safetyHoldAt && (role === "BUYER" || u.profileStatus === "ACTIVE") && (
                  <button className="btn btn-sm" onClick={() => act(u, "pause")}>Pause</button>
                )}
                {(u.safetyHoldAt || (role === "SELLER" && u.profileStatus === "PAUSED")) && u.profileStatus !== "REMOVED" && (
                  <button className="btn btn-sm" onClick={() => act(u, "unpause")}>Unpause</button>
                )}
                {u.profileStatus !== "REMOVED" ? (
                  <button className="btn btn-sm btn-danger" onClick={() => act(u, "remove")}>{u.linkedUser && !u.linkedUser.removedByAdmin ? `Remove ${role === "SELLER" ? "Mentor" : "Student"} Side` : "Remove"}</button>
                ) : (
                  <button className="btn btn-sm btn-soft" onClick={() => act(u, "restore")}>Restore</button>
                )}
                {u.linkedUser && !u.linkedUser.removedByAdmin && u.profileStatus !== "REMOVED" && (
                  <button className="btn btn-sm btn-danger" onClick={() => act(u, "block")}>Block Person</button>
                )}
              </div>
            </div>
        ))}
      </div>
      )}
      {!!users && users.length >= 200 && <p className="text-muted small">Showing the newest 200. Search to find someone else, or download the CSV for everyone.</p>}
      <PersonDrawer id={viewing} name={users?.find((u) => u.id === viewing)?.name} onClose={() => setViewing(null)} onAct={act} />
      {/* After the panel, so "Publish?" opens on top of it. */}
      {dialog}
    </section>
  );
}

// The person's details, in a panel from the right (styled in admin.css as
// .adm-drawer): status, health and flags, profile, credit, activity and
// packages, each its own section. Loads fresh each time it opens.
type Act = (u: any, action: string) => Promise<void>;

function PersonDrawer({ id, name, onClose, onAct }: { id: string | null; name?: string; onClose: () => void; onAct: Act }) {
  return (
    <Modal open={!!id} onClose={onClose} label={name ? `${name}: details` : "Person details"} wide>
      {id && <PersonDetail key={id} id={id} onAct={onAct} />}
    </Modal>
  );
}

function PersonDetail({ id, onAct }: { id: string; onAct: Act }) {
  const [d, setD] = useState<any>(null);
  const canInsights = useAdminCan("insights");
  const load = useCallback(() => fetch(`/api/admin/users/${id}`).then((r) => r.json()).then(setD).catch(() => setD({})), [id]);
  useEffect(() => void load(), [load]);
  if (!d) return <div className="adm-drawer"><LoadingBlock lines={6} /></div>;
  if (!d.user) return <div className="adm-drawer"><div className="alert alert-danger">Couldn&apos;t load this person. Close and try again.</div></div>;
  const u = d.user;
  const isMentor = u.role === "SELLER";
  // What the list's Publish / Unpublish pop-ups need to know.
  const forAct = isMentor && { ...u, listing: { missing: u.progress.sections.filter((x: any) => !x.done).map((x: any) => x.label), blockers: u.publishBlockers } };
  // Why a mentor with a full profile still isn't on Browse, if they aren't
  // (the same rules as isMentorListed in lib/mentor.ts).
  const pauseOver = u.pausedUntil && new Date(u.pausedUntil) <= new Date();
  const hidden = u.profileStatus === "REMOVED" ? "Removed" : u.safetyHoldAt ? "On Hold" : u.profileStatus === "PAUSED" && !pauseOver ? "Paused" : !u.profileCompleteAt ? "Not Published Yet" : "";
  return (
    <div className="adm-drawer">
      <header className="adm-drawer-head">
        <h2 className="modal-title">{u.name}</h2>
        <span className="text-muted small">{u.email} · {isMentor ? "mentor" : "student"}{u.createdAt ? ` · joined ${fmtDay(u.createdAt)}` : ""}</span>
      </header>
      {u.linkedUser && (
        <div className="alert small">Same login as their {u.linkedUser.role === "SELLER" ? "mentor" : "student"} account{u.linkedUser.removedByAdmin ? ", which was removed" : ""}. Each side has its own orders, messages and money.</div>
      )}
      {u.profileStatus === "REMOVED" && u.removedReason && (
        <div className="alert alert-danger small">Removed {u.removedAt ? fmtDay(u.removedAt) : ""}: {u.removedReason}</div>
      )}
      {u.safetyHoldAt && (
        <div className="alert alert-warning small">On hold since {fmtDay(u.safetyHoldAt)}{u.safetyHoldReason ? `: ${u.safetyHoldReason}` : ""}. Use Unpause once reviewed.</div>
      )}
      {d.health && (
        <DrawerSection title="Health">
          <HealthCard d={d} />
        </DrawerSection>
      )}
      {d.flags?.length > 0 && (
        <DrawerSection title="Flag History" count={d.flags.length}>
          <div>
            {d.flags.map((f: any) => (
              <div key={f.id} className="list-row small" style={{ flexWrap: "wrap" }}>
                <span className="text-muted nowrap">{fmtDay(f.createdAt)}</span>
                <span className={`badge ${(SEVERITY[f.severity] || SEVERITY[1]).cls}`}>{(SEVERITY[f.severity] || SEVERITY[1]).label}</span>
                <span className="badge badge-brand">{kindLabel(f.kind)}</span>
                <span className="grow">{f.reason}</span>
                <span className={`badge ${f.status === "UPHELD" ? "badge-danger" : f.status === "OPEN" ? "badge-warning" : ""}`}>
                  {f.status === "OPEN" ? "Open" : f.status === "UPHELD" ? `Upheld${f.action ? ` (${f.action.toLowerCase()})` : ""}` : f.action === "REVIEW_REMOVED" ? "Review Removed" : "Dismissed"}
                </span>
              </div>
            ))}
          </div>
        </DrawerSection>
      )}
      {d.actions?.length > 0 && (
        <DrawerSection title="Admin Actions" count={d.actions.length}>
          <div>
            {d.actions.map((a: any) => (
              <div key={a.id} className="list-row small">
                <span className="text-muted nowrap">{fmtDay(a.createdAt)}</span>
                <span className="grow">{a.summary}</span>
                <span className="badge">{a.admin?.name || "System"}</span>
              </div>
            ))}
          </div>
        </DrawerSection>
      )}
      <DrawerSection title={isMentor ? "Profile" : "Details"}>
        <div className="row-wrap small text-secondary">
          {isMentor && usesOwnSchool(u.mentorStage) && <span><b>{ownSchoolLabel(u.mentorStage)}:</b> {u.undergradSchool || "not added yet"}</span>}
          {isMentor && <span><b>Medical School:</b> {u.medicalSchool || (usesOwnSchool(u.mentorStage) ? "not given (optional)" : "not added yet")}</span>}
          <span><b>Signup Source:</b> {u.signupSource ? `${u.signupSource}${u.signupDetail ? ` (${u.signupDetail})` : ""}` : "unknown"}</span>
        </div>
        {isMentor && (
          <>
            <div className="row-wrap small">
              {u.credential && <span><b>Credential:</b> {u.credential}</span>}
              {u.mentorStage && <span className="badge">{labelFor(STAGES, u.mentorStage)}</span>}
              {u.schoolType && <span className="badge">{labelFor(SCHOOL_TYPES, u.schoolType)}</span>}
              {(u.bestFor || []).map((b: string) => <span key={b} className="badge">{labelFor(BEST_FOR, b)}</span>)}
              {u.hourlyRateCents ? <span><b>Rate:</b> {money(u.hourlyRateCents)}/hr</span> : <span className="text-muted">No hourly rate</span>}
              {d.rating?.count > 0 && <span>★ {d.rating.avg?.toFixed(1)} ({d.rating.count})</span>}
              <span>{u.hasAvailability ? "Call hours set" : "No call hours"}{u.timeZone ? ` · ${u.timeZone}` : ""}{u.externalCalConnected ? " · Own calendar connected" : ""}</span>
            </div>
            {u.progress && (
              <div className="small">
                <b>Profile: {u.progress.done} of {u.progress.total} sections</b>{" "}
                {u.progress.complete ? (
                  <span className={`badge ${hidden ? "badge-warning" : "badge-success"}`}>{hidden ? `Complete, Not Listed (${hidden})` : "Listed"}</span>
                ) : (
                  <span className="text-secondary">
                    ({u.listed ? (u.publishedByAdminAt ? `published by an admin ${fmtDay(u.publishedByAdminAt)}` : "on Browse") : "hidden from Browse until finished or published"}; missing: {u.progress.sections.filter((x: any) => !x.done).map((x: any) => x.label).join(", ")})
                    {!u.listed && u.publishBlockers.length > 0 && ` To publish it, it still needs ${u.publishBlockers.join(", ")}.`}
                  </span>
                )}
              </div>
            )}
            {u.bio && <p className="text-secondary small" style={{ whiteSpace: "pre-wrap" }}>{u.bio}</p>}
            <div className="row-wrap small">
              {u.gigs.map((g: any) => <span key={g.id} className="badge badge-brand">{g.title} · {money(g.price)}</span>)}
            </div>
            <div className="row-wrap">
              {u.profileStatus === "ACTIVE" && !u.safetyHoldAt && !u.listed && (
                <button type="button" className="btn btn-primary btn-sm" onClick={() => onAct(forAct, "publish").then(load)}>Publish Profile</button>
              )}
              {u.listed && u.publishedByAdminAt && !u.progress.complete && (
                <button type="button" className="btn btn-sm" onClick={() => onAct(forAct, "unpublish").then(load)}>Unpublish</button>
              )}
              <Link href={`/mentors/${u.id}`} className="link small">Open Public Profile →</Link>
            </div>
          </>
        )}
      </DrawerSection>
      {isMentor && (
        <DrawerSection title="Schools Their Students Got Into" count={(u.clientSchools || []).length}>
          <ClientSchoolsEditor userId={u.id} initial={u.clientSchools || []} />
        </DrawerSection>
      )}
      {u.role === "BUYER" && <StudentCredit userId={u.id} />}
      {d.activity?.length > 0 && (
        <DrawerSection title="Recent Activity (Private)" count={d.activity.length}>
          <div>
            {d.activity.map((a: any) => (
              <div key={a.id} className="list-row small">
                <span className="text-muted nowrap">{fmtDay(a.createdAt)}</span>
                <span className="grow">{a.text}</span>
              </div>
            ))}
          </div>
          {canInsights && <Link href="/admin/insights?tab=log" className="link small">Full Activity Log →</Link>}
        </DrawerSection>
      )}
      <DrawerSection title="Recent Packages" count={d.orders.length}>
        {d.orders.length === 0 && <span className="text-muted small">No packages.</span>}
        {d.orders.map((o: any) => (
          <Link key={o.id} href={`/orders/${o.id}`} className="between small" style={{ gap: 10 }}>
            <span className="grow">{o.packageTitle || o.gig.title} · {isMentor ? o.buyer.name : o.seller.name}</span>
            <span>{money(o.amount)}</span>
            <StatusBadge order={o} audience="admin" />
          </Link>
        ))}
      </DrawerSection>
    </div>
  );
}

// One part of the person panel: a small heading (with a count) and its content.
function DrawerSection({ title, count, extra, children }: { title: string; count?: number; extra?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="adm-drawer-section">
      <h3 className="adm-drawer-title">
        {title}
        {count != null && <span className="tab-count">{count}</span>}
        {extra}
      </h3>
      {children}
    </section>
  );
}

// "Successful clients at" (Nov 2026): the schools a mentor's students got
// into, shown as logos on their card and profile. Mentors add them in My
// profile; admins fill them in here for mentors already on the site.
function ClientSchoolsEditor({ userId, initial }: { userId: string; initial: string[] }) {
  const [text, setText] = useState(initial.join("\n"));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  async function save() {
    setSaving(true);
    setMsg(null);
    const schools = text.split("\n").map((x) => x.trim()).filter(Boolean);
    const res = await fetch(`/api/admin/users/${userId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "clientSchools", schools }) }).catch(() => Response.error());
    const d = await res.json().catch(() => ({}));
    setSaving(false);
    if (res.ok && d.user) setText((d.user.clientSchools || []).join("\n"));
    setMsg({ ok: res.ok, text: res.ok ? "Saved. The profile updates within a minute." : d.error || "Couldn't save" });
  }
  return (
    <div className="stack-sm">
        <label className="field" style={{ marginBottom: 0 }}>
          <span className="field-label">One School per Line, Best First</span>
          <textarea className="input" style={{ minHeight: 110 }} value={text} onChange={(e) => setText(e.target.value)} placeholder={"Harvard Medical School\nStanford University School of Medicine"} />
          <span className="field-help">Shown as logos on their card (&ldquo;Successful clients at&rdquo;) and profile (&ldquo;[Name]&rsquo;s students got into&rdquo;). Upload logos in Website → Site Settings → School Logos (a school without one shows its initials).</span>
        </label>
        <div className="row-wrap">
          <button type="button" className="btn btn-primary btn-sm" disabled={saving} onClick={save}>{saving ? "Saving…" : "Save Schools"}</button>
          {msg && <span role="status" className="small" style={{ color: msg.ok ? "var(--success-fg)" : "var(--danger)" }}>{msg.text}</span>}
        </div>
    </div>
  );
}

// A student's MentorsMD credit: balance, history, and (Orders permission)
// a manual adjustment with a required reason (saved in the action log).
function StudentCredit({ userId }: { userId: string }) {
  const canAdjust = useAdminCan("orders");
  const [data, setData] = useState<{ balanceCents: number; entries: any[] } | null>(null);
  const [amount, setAmount] = useState("");
  const [sign, setSign] = useState<1 | -1>(1);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { confirm, dialog } = useConfirm();
  const [failed, setFailed] = useState(false);
  const load = useCallback(() => {
    setFailed(false);
    fetch(`/api/admin/users/${userId}/credit`).then((r) => (r.ok ? r.json() : Promise.reject())).then((d) => setData({ balanceCents: d.balanceCents ?? 0, entries: d.entries || [] })).catch(() => setFailed(true));
  }, [userId]);
  useEffect(load, [load]);

  async function save() {
    setError("");
    const cents = Math.round(Number(amount) * 100);
    if (!Number.isFinite(cents) || cents <= 0) return setError("Enter an amount.");
    if (!reason.trim()) return setError("Say why (it's saved in the action log).");
    if (!(await confirm({ title: `${sign > 0 ? "Add" : "Remove"} ${money(cents)} of credit ${sign > 0 ? "to" : "from"} this student?`, body: sign > 0 ? "They get an email (without the reason)." : undefined, confirmLabel: sign > 0 ? "Add Credit" : "Remove Credit", danger: sign < 0 }))) return;
    setBusy(true);
    const res = await fetch(`/api/admin/users/${userId}/credit`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ amountCents: sign * cents, reason }) }).catch(() => Response.error());
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setError(d.error || "That didn't work");
    setData({ balanceCents: d.balanceCents, entries: d.entries || [] });
    setAmount("");
    setReason("");
  }

  return (
    <DrawerSection title="MentorsMD Credit" extra={<span className="adm-drawer-value">{data ? `${money(data.balanceCents)} left` : "…"}</span>}>
        {dialog}
        {failed && <LoadFailed onRetry={load} />}
        {data && data.entries.length === 0 && <span className="text-muted small">No credit history.</span>}
        {(data?.entries || []).map((e: any) => (
          <div key={e.id} className="list-row small" style={{ flexWrap: "wrap" }}>
            <span className="text-muted nowrap">{fmtDay(e.createdAt)}</span>
            <span className="grow">
              {CREDIT_REASON_LABEL[e.reason] || e.reason}
              {e.packageTitle ? ` · ${e.packageTitle}` : ""}
              {e.note ? ` · ${e.note}` : ""}
              {e.adminName ? ` · by ${e.adminName}` : ""}
            </span>
            <b style={{ color: e.amountCents < 0 ? "var(--danger)" : undefined }}>{e.amountCents < 0 ? "−" : "+"}{money(Math.abs(e.amountCents))}</b>
          </div>
        ))}
        {canAdjust ? (
          <div className="stack-sm" style={{ paddingTop: 6 }}>
            <b className="small">Adjust Credit</b>
            <div className="row-wrap">
              <select className="input" style={{ marginBottom: 0, width: "auto" }} value={sign} onChange={(e) => setSign(Number(e.target.value) as 1 | -1)} aria-label="Add or remove">
                <option value={1}>Add</option>
                <option value={-1}>Remove</option>
              </select>
              <input className="input" inputMode="decimal" aria-label="Amount in dollars" placeholder="Amount, e.g. 25" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} style={{ marginBottom: 0, maxWidth: 140 }} />
              <input className="input grow" aria-label="Reason" placeholder="Reason (required, for the action log)" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} style={{ marginBottom: 0, minWidth: 200 }} />
              <button type="button" className="btn btn-sm" disabled={busy} onClick={save}>Save</button>
            </div>
            <span className="text-muted small">Added credit emails the student (without the reason). Credit never expires and works with any mentor.</span>
            {error && <div role="alert" className="alert alert-danger small">{error}</div>}
          </div>
        ) : (
          <span className="text-muted small">Changing credit needs the Orders permission.</span>
        )}
    </DrawerSection>
  );
}

// Health scorecard (#89): flags and performance numbers. Flag history and
// admin actions are their own sections in the person panel.
function HealthCard({ d }: { d: any }) {
  const h = d.health;
  const canMinors = useAdminCan("minors");
  const u = d.user;
  if (!h) return null;
  const m = h.metrics;
  const consentWord = `Consent ${u.minorStatus === "CONSENTED" ? "Given" : u.minorStatus === "PENDING" ? "Pending" : "Not Given"}`;
  const cls = h.label === "Good" ? "badge-success" : h.label === "Watch" ? "badge-warning" : "badge-danger";
  return (
    <div className="stack-sm">
      <div className="row-wrap small">
        <span className={`badge ${cls}`}>{h.label}</span>
        <span>{h.openFlags} open flag{h.openFlags === 1 ? "" : "s"}{h.highOpen ? ` (${h.highOpen} high)` : ""}</span>
        <span>· {h.upheld90} upheld in 90 days</span>
        {u.role === "BUYER" && <span>· email {u.emailVerified ? "confirmed" : "not confirmed"}</span>}
        {u.role === "BUYER" && (
          <span>
            · {u.dateOfBirth ? `born ${fmtDay(u.dateOfBirth, { timeZone: "UTC" })}` : "no date of birth yet"}
            {u.minorStatus ? <> (under 18: {canMinors ? <Link href="/admin/minors" className="link">{consentWord}</Link> : consentWord})</> : u.becameAdultAt ? " (turned 18 here)" : ""}
          </span>
        )}
        {u.role === "SELLER" && <span>· agreement {u.mentorAgreementVersion ? `v${u.mentorAgreementVersion}${u.mentorAgreementAt ? `, accepted ${fmtDay(u.mentorAgreementAt)}` : ""}` : "not accepted yet"}</span>}
        <span>· last active {u.lastActiveAt ? fmtDay(u.lastActiveAt) : "unknown"}</span>
      </div>
      {m && (
        <div className="kv-grid">
          <div><span>Average Reply (30 Days)</span>{m.avgReplyHours === null ? "-" : `${m.avgReplyHours.toFixed(1)} h`}</div>
          <div><span>Unanswered 48h+</span>{m.unanswered.length}</div>
          <div><span>Late or Overdue (60 Days)</span>{m.overdue60}</div>
          <div><span>Call No-Shows (60 Days)</span>{m.noShows60}</div>
          <div><span>Late Cancels (60 Days)</span>{m.lateCancels60}</div>
          <div><span>Revision, Dispute or Refund</span>{m.problemRate === null ? "-" : `${Math.round(m.problemRate * 100)}% of ${m.orders90}`}</div>
          <div><span>Rating</span>{m.ratingAvg === null ? "-" : `${m.ratingAvg.toFixed(1)} (${m.ratingCount})`}{m.oneStar60 ? ` · ${m.oneStar60}× 1-star` : ""}</div>
          <div><span>Conversations → Orders (60 Days)</span>{m.convertedConversations60} / {m.conversations60}</div>
        </div>
      )}
      {h.issues.length > 0 && (
        <ul className="small text-secondary" style={{ paddingLeft: 18, margin: 0 }}>
          {h.issues.map((i: any) => <li key={i.key}><b>{i.reason}:</b> {i.details}</li>)}
        </ul>
      )}
    </div>
  );
}
