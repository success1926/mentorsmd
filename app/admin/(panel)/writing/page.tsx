"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { EmptyState, LoadingBlock, PageHeader } from "@/components/ui";
import { LoadFailed } from "@/components/LoadFailed";
import { fmtDateTime } from "@/lib/format";
import { EVENT_LABEL, kindLabel, minutesLabel, statusLabel } from "@/lib/writingRules";

// Admin -> Student writing (read-only, lib/writing.ts): every student's
// documents, the History across all of them, and writing time mentors
// logged. Opening a document shows every draft and every comment.
export default function AdminWritingPage() {
  const [data, setData] = useState<any | null>(null);
  const [tab, setTab] = useState<"docs" | "history" | "time">("docs");
  const [q, setQ] = useState("");
  const [failed, setFailed] = useState(false);
  const load = useCallback(() => {
    setFailed(false);
    fetch("/api/admin/writing").then((r) => (r.ok ? r.json() : Promise.reject())).then((d) => setData({ docs: d.docs || [], events: d.events || [], hours: d.hours || [] })).catch(() => setFailed(true));
  }, []);
  useEffect(load, [load]);
  if (!data && failed) return <div className="page"><LoadFailed onRetry={load} /></div>;
  if (!data) return <div className="page"><LoadingBlock lines={8} /></div>;
  const term = q.trim().toLowerCase();
  const match = (...xs: (string | null | undefined)[]) => !term || xs.some((x) => x?.toLowerCase().includes(term));
  const docs = (data.docs || []).filter((d: any) => match(d.title, d.student?.name, d.school, ...d.shares.map((s: any) => s.name)));
  const events = (data.events || []).filter((e: any) => match(e.doc.title, e.doc.studentName, e.actor?.name, e.detail));
  const hours = (data.hours || []).filter((h: any) => match(h.doc?.title, h.doc?.studentName, h.mentorName));

  const noMatch = <EmptyState action={<button type="button" className="btn btn-sm" onClick={() => setQ("")}>Clear Search</button>}>Nothing matches this search.</EmptyState>;
  const newest = (n: number, what: string) => <p className="text-muted small">Showing the newest {n.toLocaleString("en-US")} {what}.</p>;

  return (
    <div className="page stack-lg" style={{ gap: 20 }}>
      <PageHeader title="Student Writing" lede="Every student's Writing Room: documents, drafts and every mentor's comments. Read-only: admins can't edit or comment." />
      <div className="row-wrap" style={{ gap: 10 }}>
        <div className="wr-tabs" role="group" aria-label="Show">
          <button className="wr-tab" aria-pressed={tab === "docs"} onClick={() => setTab("docs")}>Documents ({data.docs.length})</button>
          <button className="wr-tab" aria-pressed={tab === "history"} onClick={() => setTab("history")}>History</button>
          <button className="wr-tab" aria-pressed={tab === "time"} onClick={() => setTab("time")}>Writing Time</button>
        </div>
        <input className="input" type="search" style={{ maxWidth: 280 }} placeholder="Search students, mentors or titles" aria-label="Search" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      {tab === "docs" && (docs.length === 0 && data.docs.length > 0 ? noMatch : docs.length === 0 ? <EmptyState title="No Documents Yet">Students' documents show here once they start writing.</EmptyState> : (
        <div className="table-wrap">
          <table className="data-table stack-phone">
            <thead><tr><th>Student</th><th>Document</th><th>Shared With</th><th>Status</th><th>Open Comments</th><th>Edited</th></tr></thead>
            <tbody>
              {docs.map((d: any) => {
                const s = statusLabel(d.status, { shared: d.shared });
                return (
                  <tr key={d.id}>
                    <td data-label="Student" style={{ whiteSpace: "normal", minWidth: 120 }}><div>{d.student?.name}{d.minor ? <span className="badge" style={{ marginLeft: 6 }}>Under 18</span> : null}</div></td>
                    <td data-label="Document" style={{ whiteSpace: "normal", minWidth: 180 }}><div><Link className="link" href={`/admin/writing/${d.id}`}>{d.title}</Link><div className="small text-muted">{kindLabel(d.kind)}{d.school ? ` · ${d.school}` : ""}</div></div></td>
                    <td data-label="Shared With" style={{ whiteSpace: "normal", minWidth: 130 }}>{d.shares.map((x: any) => x.name).join(", ") || <span className="text-muted">Only the Student</span>}</td>
                    <td data-label="Status"><span className={`badge ${s.tone ? `badge-${s.tone}` : ""}`}>{s.text}</span></td>
                    <td data-label="Open Comments">{d.openComments}</td>
                    <td data-label="Edited" style={{ whiteSpace: "nowrap" }}>{fmtDateTime(d.updatedAt)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ))}
      {tab === "docs" && data.docs.length >= 1000 && newest(1000, "documents")}

      {tab === "history" && (events.length === 0 && data.events.length > 0 ? noMatch : (
        <div className="table-wrap">
          <table className="data-table stack-phone">
            <thead><tr><th>When</th><th>Who</th><th>What</th><th>Document</th></tr></thead>
            <tbody>
              {events.map((e: any) => (
                <tr key={e.id}>
                  <td data-label="When" style={{ whiteSpace: "nowrap" }}>{fmtDateTime(e.createdAt)}</td>
                  <td data-label="Who" style={{ whiteSpace: "normal", minWidth: 120 }}><div>{e.actor?.name || "-"}<div className="small text-muted">{e.actor?.role === "SELLER" ? "Mentor" : e.actor?.role === "BUYER" ? "Student" : e.actor?.role === "ADMIN" ? "Admin" : ""}</div></div></td>
                  <td data-label="What" style={{ whiteSpace: "normal", minWidth: 180 }}>{EVENT_LABEL[e.action] || e.action}{e.detail ? ` ${e.detail}` : ""}</td>
                  <td data-label="Document" style={{ whiteSpace: "normal", minWidth: 180 }}><div><Link className="link" href={`/admin/writing/${e.doc.id}`}>{e.doc.title}</Link><div className="small text-muted">{e.doc.studentName}</div></div></td>
                </tr>
              ))}
            </tbody>
          </table>
          {events.length === 0 && <p className="text-muted" style={{ padding: 16 }}>Nothing yet.</p>}
        </div>
      ))}
      {tab === "history" && data.events.length >= 500 && newest(500, "changes")}

      {tab === "time" && (hours.length === 0 && data.hours.length > 0 ? noMatch : (
        <div className="table-wrap">
          <table className="data-table stack-phone">
            <thead><tr><th>When</th><th>Mentor</th><th>Student</th><th>Document</th><th>Time</th><th>Package</th></tr></thead>
            <tbody>
              {hours.map((h: any) => (
                <tr key={h.id} style={h.voided ? { opacity: 0.5 } : undefined}>
                  <td data-label="When" style={{ whiteSpace: "nowrap" }}>{fmtDateTime(h.createdAt)}</td>
                  <td data-label="Mentor" style={{ whiteSpace: "normal", minWidth: 120 }}>{h.mentorName}</td>
                  <td data-label="Student" style={{ whiteSpace: "normal", minWidth: 120 }}><div>{h.doc?.studentName}</div></td>
                  <td data-label="Document" style={{ whiteSpace: "normal", minWidth: 180 }}><div>{h.doc ? <Link className="link" href={`/admin/writing/${h.doc.id}`}>{h.doc.title}</Link> : "-"}</div></td>
                  <td data-label="Time" style={{ whiteSpace: "nowrap" }}>{minutesLabel(h.minutes)}{h.voided ? " (taken back)" : ""}</td>
                  <td data-label="Package"><Link className="link" href={`/orders/${h.orderId}`}>Open</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
          {hours.length === 0 && <p className="text-muted" style={{ padding: 16 }}>No writing time logged yet.</p>}
        </div>
      ))}
      {tab === "time" && data.hours.length >= 500 && newest(500, "entries")}
    </div>
  );
}
