"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { EmptyState, LoadingBlock, PageHeader } from "@/components/ui";
import { fmtDateTime } from "@/lib/format";
import { EVENT_LABEL, kindLabel, minutesLabel, statusLabel } from "@/lib/writingRules";

// Admin -> Student writing (read-only, lib/writing.ts): every student's
// documents, the History across all of them, and writing time mentors
// logged. Opening a document shows every draft and every comment.
export default function AdminWritingPage() {
  const [data, setData] = useState<any | null>(null);
  const [tab, setTab] = useState<"docs" | "history" | "time">("docs");
  const [q, setQ] = useState("");
  useEffect(() => {
    fetch("/api/admin/writing").then((r) => r.json()).then(setData).catch(() => setData({ docs: [], events: [], hours: [] }));
  }, []);
  if (!data) return <div className="page"><LoadingBlock lines={8} /></div>;
  const term = q.trim().toLowerCase();
  const match = (...xs: (string | null | undefined)[]) => !term || xs.some((x) => x?.toLowerCase().includes(term));
  const docs = (data.docs || []).filter((d: any) => match(d.title, d.student?.name, d.school, ...d.shares.map((s: any) => s.name)));
  const events = (data.events || []).filter((e: any) => match(e.doc.title, e.doc.studentName, e.actor?.name, e.detail));
  const hours = (data.hours || []).filter((h: any) => match(h.doc?.title, h.doc?.studentName, h.mentorName));

  return (
    <div className="page stack-lg" style={{ gap: 20 }}>
      <PageHeader title="Student writing" lede="Every student's Writing Room: documents, drafts and every mentor's comments. Read-only: admins can't edit or comment." />
      <div className="row-wrap" style={{ gap: 10 }}>
        <div className="wr-tabs" role="group" aria-label="Show">
          <button className="wr-tab" aria-pressed={tab === "docs"} onClick={() => setTab("docs")}>Documents ({data.docs.length})</button>
          <button className="wr-tab" aria-pressed={tab === "history"} onClick={() => setTab("history")}>History</button>
          <button className="wr-tab" aria-pressed={tab === "time"} onClick={() => setTab("time")}>Writing time</button>
        </div>
        <input className="input" type="search" style={{ maxWidth: 280 }} placeholder="Search students, mentors or titles" aria-label="Search" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      {tab === "docs" && (docs.length === 0 ? <EmptyState title="No documents yet">Students' documents show here once they start writing.</EmptyState> : (
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th>Student</th><th>Document</th><th>Shared with</th><th>Status</th><th>Open comments</th><th>Edited</th></tr></thead>
            <tbody>
              {docs.map((d: any) => {
                const s = statusLabel(d.status, { shared: d.shared });
                return (
                  <tr key={d.id}>
                    <td>{d.student?.name}{d.minor ? <span className="badge" style={{ marginLeft: 6 }}>Under 18</span> : null}</td>
                    <td><Link className="link" href={`/admin/writing/${d.id}`}>{d.title}</Link><div className="small text-muted">{kindLabel(d.kind)}{d.school ? ` · ${d.school}` : ""}</div></td>
                    <td>{d.shares.map((x: any) => x.name).join(", ") || <span className="text-muted">Only the student</span>}</td>
                    <td><span className={`badge ${s.tone ? `badge-${s.tone}` : ""}`}>{s.text}</span></td>
                    <td>{d.openComments}</td>
                    <td style={{ whiteSpace: "nowrap" }}>{fmtDateTime(d.updatedAt)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ))}

      {tab === "history" && (
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th>When</th><th>Who</th><th>What</th><th>Document</th></tr></thead>
            <tbody>
              {events.map((e: any) => (
                <tr key={e.id}>
                  <td style={{ whiteSpace: "nowrap" }}>{fmtDateTime(e.createdAt)}</td>
                  <td>{e.actor?.name || "—"}<div className="small text-muted">{e.actor?.role === "SELLER" ? "Mentor" : e.actor?.role === "BUYER" ? "Student" : e.actor?.role === "ADMIN" ? "Admin" : ""}</div></td>
                  <td>{EVENT_LABEL[e.action] || e.action}{e.detail ? ` ${e.detail}` : ""}</td>
                  <td><Link className="link" href={`/admin/writing/${e.doc.id}`}>{e.doc.title}</Link><div className="small text-muted">{e.doc.studentName}</div></td>
                </tr>
              ))}
            </tbody>
          </table>
          {events.length === 0 && <p className="text-muted" style={{ padding: 16 }}>Nothing yet.</p>}
        </div>
      )}

      {tab === "time" && (
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th>When</th><th>Mentor</th><th>Student</th><th>Document</th><th>Time</th><th>Package</th></tr></thead>
            <tbody>
              {hours.map((h: any) => (
                <tr key={h.id} style={h.voided ? { opacity: 0.5 } : undefined}>
                  <td style={{ whiteSpace: "nowrap" }}>{fmtDateTime(h.createdAt)}</td>
                  <td>{h.mentorName}</td>
                  <td>{h.doc?.studentName}</td>
                  <td>{h.doc ? <Link className="link" href={`/admin/writing/${h.doc.id}`}>{h.doc.title}</Link> : "—"}</td>
                  <td style={{ whiteSpace: "nowrap" }}>{minutesLabel(h.minutes)}{h.voided ? " (taken back)" : ""}</td>
                  <td><Link className="link" href={`/orders/${h.orderId}`}>Open</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
          {hours.length === 0 && <p className="text-muted" style={{ padding: 16 }}>No writing time logged yet.</p>}
        </div>
      )}
    </div>
  );
}
