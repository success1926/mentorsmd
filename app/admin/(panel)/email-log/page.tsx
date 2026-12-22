"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { EmailTabs } from "@/components/admin/AdminTabs";
import { EMAILS, EMAIL_LIST, GROUP_LABELS, GROUP_ORDER } from "@/lib/emailTemplates";
import { ShowMore } from "@/components/admin/ShowMore";
import { LoadingBlock, PageHeader } from "@/components/ui";
import { LoadFailed } from "@/components/LoadFailed";
import { titleCase } from "@/lib/titleCase";
import { fmtDateTime } from "@/lib/format";

type Row = { id: string; createdAt: string; templateKey: string; toEmail: string; subject: string; status: string; providerId: string | null; error: string | null };

// Admin -> Emails -> Sent log: every email the site tried to send in the last 90
// days (who, which email, subject, sent or failed). Bodies aren't kept.
// "Show More" adds the next page of older ones under the list.
export default function AdminEmailLogPage() {
  const { data: session, status } = useSession();
  const isAdmin = (session?.user as any)?.role === "ADMIN";
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [key, setKey] = useState("");
  const [state, setState] = useState("");
  const page = useRef(1); // the last page that loaded
  const [data, setData] = useState<{ total: number; pageSize: number; rows: Row[] } | null>(null);
  const [error, setError] = useState("");
  const [loadingMore, setLoadingMore] = useState(false);

  const params = useCallback(
    (extra: Record<string, string> = {}) => {
      const sp = new URLSearchParams();
      if (query) sp.set("q", query);
      if (key) sp.set("key", key);
      if (state) sp.set("status", state);
      for (const [k, v] of Object.entries(extra)) sp.set(k, v);
      return sp.toString();
    },
    [query, key, state]
  );

  // Page 1 replaces the list (new search or filter); later pages add to it.
  // The page only counts once it loaded, so a failed one can be tried again,
  // and only the newest request is shown.
  const latest = useRef(0);
  const load = useCallback(
    (want: number) => {
      const n = ++latest.current;
      setError("");
      setLoadingMore(want > 1);
      fetch(`/api/admin/emails/log?${params({ page: String(want) })}`)
        .then((r) => r.json())
        .then((d) => {
          if (n !== latest.current) return;
          if (!d.rows) return setError(d.error || "Couldn't load the log.");
          page.current = want;
          setData((prev) => {
            if (want === 1 || !prev) return d;
            const have = new Set(prev.rows.map((r) => r.id));
            return { ...d, rows: [...prev.rows, ...d.rows.filter((r: Row) => !have.has(r.id))] };
          });
        })
        .catch(() => n === latest.current && setError("Couldn't load the log."))
        .finally(() => n === latest.current && setLoadingMore(false));
    },
    [params]
  );
  const retry = useRef(1);
  const go = (want: number) => {
    retry.current = want;
    load(want);
  };
  useEffect(() => {
    if (!isAdmin) return;
    retry.current = 1;
    load(1);
  }, [isAdmin, load]);

  if (status === "loading") return <div className="page"><LoadingBlock lines={5} /></div>;
  if (!isAdmin) return <div className="page-narrow"><div className="alert alert-danger">Admin access required.</div></div>;

  return (
    <div className="page stack-lg" style={{ gap: 28 }}>
      <PageHeader title="Emails" lede="Every email the site tried to send in the last 90 days, newest first. The text of each email isn't kept, only who it went to, which email and whether it was sent." />
      <EmailTabs />

      <form
        className="ins-filters"
        onSubmit={(e) => {
          e.preventDefault();
          setQuery(q.trim());
        }}
      >
        <div className="field">
          <label className="field-label" htmlFor="log-q">Email Address</label>
          <input id="log-q" className="input" type="search" placeholder="Search by email" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="field">
          <label className="field-label" htmlFor="log-key">Email</label>
          <select id="log-key" className="input" value={key} onChange={(e) => { setKey(e.target.value); }}>
            <option value="">All Emails</option>
            {GROUP_ORDER.map((g) => (
              <optgroup key={g} label={GROUP_LABELS[g]}>
                {EMAIL_LIST.filter((d) => d.group === g).map((d) => <option key={d.key} value={d.key}>{titleCase(d.name)}</option>)}
              </optgroup>
            ))}
          </select>
        </div>
        <div className="field">
          <label className="field-label" htmlFor="log-status">Status</label>
          <select id="log-status" className="input" value={state} onChange={(e) => { setState(e.target.value); }}>
            <option value="">Sent and Failed</option>
            <option value="SENT">Sent</option>
            <option value="FAILED">Failed</option>
          </select>
        </div>
        <button className="btn" type="submit">Search</button>
        <a className="btn" href={`/api/admin/emails/log?${params({ format: "csv" })}`}>Download CSV</a>
      </form>

      {error && <LoadFailed text={error} onRetry={() => load(retry.current)} />}
      {!data && !error && <LoadingBlock lines={6} title={false} />}
      {data && (
        <div className="stack-sm">
          <span className="text-muted">{data.total.toLocaleString()} email{data.total === 1 ? "" : "s"}</span>
          <div className="table-wrap">
            <table className="data-table stack-phone">
              <thead>
                <tr><th>When</th><th>To</th><th>Email</th><th>Subject</th><th>Status</th></tr>
              </thead>
              <tbody>
                {data.rows.length === 0 && (
                  <tr><td colSpan={5} className="text-muted">Nothing found.</td></tr>
                )}
                {data.rows.map((r) => (
                  <tr key={r.id}>
                    <td data-label="When">{fmtDateTime(r.createdAt)}</td>
                    <td data-label="To">{r.toEmail}</td>
                    <td data-label="Email">{EMAILS[r.templateKey] ? <Link href={`/admin/emails/${r.templateKey}`}>{titleCase(EMAILS[r.templateKey].name)}</Link> : r.templateKey}</td>
                    <td className="wrap-cell" data-label="Subject">{r.subject}</td>
                    <td className="wrap-cell" data-label="Status">
                      <div>{r.status === "SENT" ? <span className="badge badge-success">Sent</span> : <span className="badge badge-danger">Failed</span>}
                      {r.error && <div className="text-muted" style={{ marginTop: 4 }}>{r.error}</div>}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {data.rows.length < data.total && <ShowMore busy={loadingMore} onClick={() => go(page.current + 1)} />}
        </div>
      )}
    </div>
  );
}
