"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CopyLink } from "@/components/admin/CopyLink";
import { useConfirm } from "@/components/ConfirmDialog";
import { Collapsible, EmptyState, LoadingBlock } from "@/components/ui";
import { LoadFailed } from "@/components/LoadFailed";
import { fmtDay } from "@/lib/format";

// Admin -> Mentors: invite a mentor by email, resend or cancel invites,
// and who has joined.

export function MentorInvites() {
  const [invites, setInvites] = useState<any[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [creating, setCreating] = useState(false);
  // `link`: the invite link, shown with a Copy button when the email failed.
  const [notice, setNotice] = useState<{ ok: boolean; text: string; link?: string } | null>(null);
  const { confirm, dialog } = useConfirm();

  const loadInvites = useCallback(() => {
    setFailed(false);
    fetch("/api/invites").then((r) => (r.ok ? r.json() : Promise.reject())).then((d) => setInvites(d.invites || [])).catch(() => setFailed(true));
  }, []);
  useEffect(loadInvites, [loadInvites]);

  async function createInvite() {
    if (creating || !email.trim()) return;
    setCreating(true);
    setNotice(null);
    const res = await fetch("/api/invites", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email }) }).catch(() => Response.error());
    const data = await res.json().catch(() => ({}));
    setCreating(false);
    if (!res.ok) return setNotice({ ok: false, text: data.error || "Couldn't create the invite." });
    setEmail("");
    setNotice(data.emailSent === false ? { ok: false, text: data.warning || "Invite created but the email failed. Try Resend.", link: data.link } : { ok: true, text: `Invite sent to ${data.invite?.email}.${data.student ? " They already have a student account, so they log in to accept and get a mentor side on the same login." : ""}` });
    loadInvites();
  }

  async function resend(id: string) {
    setBusyId(id);
    setNotice(null);
    const res = await fetch(`/api/invites/${id}/resend`, { method: "POST" }).catch(() => Response.error());
    const data = await res.json().catch(() => ({}));
    setBusyId(null);
    setNotice(res.ok ? { ok: true, text: "Invite email re-sent." } : { ok: false, text: data.error || "The email failed to send.", link: data.link });
    // Resending gives the link a fresh 7 days, so reload to flip "Expired" back to "Pending".
    loadInvites();
  }

  async function cancelInvite(inv: any) {
    if (!(await confirm({ title: `Cancel the Invite for ${inv.email}?`, body: "Their link stops working.", confirmLabel: "Cancel Invite", cancelLabel: "Keep It", danger: true }))) return;
    setBusyId(inv.id);
    const res = await fetch(`/api/invites/${inv.id}`, { method: "DELETE" }).catch(() => Response.error());
    const data = await res.json().catch(() => ({}));
    setBusyId(null);
    setNotice(res.ok ? null : { ok: false, text: data.error || "Couldn't cancel the invite." });
    loadInvites();
  }

  const joined = (invites || []).filter((i) => i.status === "REDEEMED");
  const pending = (invites || []).filter((i) => i.status !== "REDEEMED");

  return (
    <>
      {dialog}
      {notice && (
        <div role="status" className={`alert ${notice.ok ? "alert-success" : "alert-danger"}`}>
          {notice.text}
          {notice.link && <CopyLink link={notice.link} />}
        </div>
      )}
      <section className="stack-sm">
        <h2 className="block-title">Invite a Mentor</h2>
        <div className="card stack">
          <span className="text-secondary">We email a one-time link (valid 7 days). If the email fails, you get the link here to copy and send yourself.</span>
          <div className="row">
            <input className="input grow" style={{ marginBottom: 0 }} type="email" placeholder="Mentor's email" aria-label="Mentor's email" value={email} onChange={(e) => setEmail(e.target.value)} onKeyDown={(e) => e.key === "Enter" && createInvite()} />
            <button onClick={createInvite} disabled={creating || !email.trim()} className="btn btn-primary">{creating ? "Sending…" : "Send Invite"}</button>
          </div>
        </div>
        {failed && <LoadFailed onRetry={loadInvites} />}
        {!invites && !failed && <LoadingBlock lines={3} title={false} />}
        {invites && <>
        <Collapsible title="Pending" count={pending.length} bodyClassName="adm-collapse-list">
            {pending.length === 0 && <EmptyState>No pending invites.</EmptyState>}
            {pending.map((inv) => {
              const expired = inv.status === "EXPIRED" || (inv.status === "PENDING" && new Date(inv.expiresAt) < new Date());
              return (
                <div key={inv.id} className="list-row" style={{ flexWrap: "wrap" }}>
                  <div className="grow stack-sm" style={{ gap: 2 }}>
                    <b>{inv.email}</b>
                    <span className="text-muted">Sent {fmtDay(inv.createdAt)}</span>
                  </div>
                  <span className={`badge ${expired || inv.status === "REVOKED" ? "" : "badge-warning"}`}>
                    {inv.status === "REVOKED" ? "Cancelled" : expired ? "Expired" : "Pending"}
                  </span>
                  {(inv.status === "PENDING" || inv.status === "EXPIRED") && <button type="button" onClick={() => resend(inv.id)} disabled={busyId === inv.id} className="btn btn-sm">{busyId === inv.id ? "Working…" : "Resend"}</button>}
                  <button type="button" onClick={() => cancelInvite(inv)} disabled={busyId === inv.id} className="btn btn-sm btn-danger">{inv.status === "PENDING" && !expired ? "Cancel" : "Delete"}</button>
                </div>
              );
            })}
        </Collapsible>
        <Collapsible title="Joined" count={joined.length} bodyClassName="adm-collapse-list">
            {joined.length === 0 && <EmptyState>Nobody has joined yet.</EmptyState>}
            {joined.map((inv) => (
              <div key={inv.id} className="list-row">
                <div className="grow stack-sm" style={{ gap: 2 }}>
                  <b>{inv.joinedUser?.name || inv.email}</b>
                  <span className="text-muted">{inv.email}{inv.joinedUser?.createdAt ? ` · joined ${fmtDay(inv.joinedUser.createdAt)}` : ""}</span>
                </div>
                <span className="badge badge-success">Joined</span>
                {inv.redeemedByUserId && <Link href={`/mentors/${inv.redeemedByUserId}`} className="btn btn-sm">Profile</Link>}
              </div>
            ))}
        </Collapsible>
        </>}
      </section>
    </>
  );
}
