"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { LoadingBlock, PageHeader } from "@/components/ui";
import { LoadFailed } from "@/components/LoadFailed";
import { titleCase } from "@/lib/titleCase";
import { fmtDateTime } from "@/lib/format";

type PageRow = { key: string; label: string; path: string; about: string | null; hasDraft: boolean; updatedAt: string | null; publishedAt: string | null };

// Admin -> Website: pick a page to edit its text and photos.
export default function AdminWebsitePage() {
  const { data: session, status } = useSession();
  const isAdmin = (session?.user as any)?.role === "ADMIN";
  const [pages, setPages] = useState<PageRow[] | null>(null);
  const [setupNeeded, setSetupNeeded] = useState(false);

  const [failed, setFailed] = useState(false);

  const load = useCallback(() => {
    setFailed(false);
    fetch("/api/admin/website")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => {
        setPages(d.pages || []);
        setSetupNeeded(!!d.setupNeeded);
      })
      .catch(() => setFailed(true));
  }, []);
  useEffect(() => {
    if (isAdmin) load();
  }, [isAdmin, load]);

  if (status === "loading") return <div className="page"><LoadingBlock lines={5} /></div>;
  if (!isAdmin) return <div className="page-narrow"><div className="alert alert-danger">Admin access required.</div></div>;

  return (
    <div className="page stack-lg" style={{ gap: 28 }}>
      <PageHeader
        title="Website"
        lede="Change the text, photos and layout of the public site. Changes save as a draft automatically; check them in the preview, then publish. Tip: while logged in, hover any section of these pages on the site and click “Edit” to jump here."
      />
      {setupNeeded && (
        <div className="alert alert-danger">The website editor&apos;s database table isn&apos;t set up yet (prisma/applied/website-editor-2026-10.sql). The site is showing its built-in text.</div>
      )}
      {failed && <LoadFailed onRetry={load} />}
      {pages === null && !failed && <LoadingBlock lines={0} cards={4} title={false} />}
      <div className="stack" style={{ gap: 12 }}>
        {pages?.map((p) => (
          <Link key={p.key} href={`/admin/website/${p.key}`} className="card row" style={{ gap: 16, justifyContent: "space-between", flexWrap: "wrap" }}>
            <span className="stack-sm" style={{ gap: 2 }}>
              <b className="card-title">{titleCase(p.label)}</b>
              <span className="text-secondary small">
                {p.about || p.path}
                {p.publishedAt ? ` · last published ${fmtDateTime(p.publishedAt)}` : " · built-in text"}
              </span>
            </span>
            <span className="row" style={{ gap: 10 }}>
              {p.hasDraft ? <span className="badge badge-pink">Unpublished Changes</span> : <span className="badge">Up to Date</span>}
              <span aria-hidden="true">→</span>
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
}
