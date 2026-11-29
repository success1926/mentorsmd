import Link from "next/link";
import { notFound } from "next/navigation";
import "@/app/writing.css";
import { prisma } from "@/lib/prisma";
import { consentByViewToken } from "@/lib/minors";
import { fmtDateTime } from "@/lib/format";
import { kindLabel, unitLabel, countOf, htmlToText } from "@/lib/writingRules";
import { parentCanSee } from "@/lib/writing";

export const dynamic = "force-dynamic";
export const metadata = { title: "Writing", robots: { index: false } };

// One document on the parent page: the main draft and the comments,
// read-only. Same rules as the list (lib/writing.ts parentCanSee).
export default async function ParentWritingDocPage({ params }: { params: { token: string; docId: string } }) {
  const consent = await consentByViewToken(params.token);
  if (!consent) notFound();
  const doc = await prisma.writingDoc.findFirst({
    where: { id: params.docId, studentId: consent.userId, deletedAt: null },
    include: {
      student: { select: { writingParentView: true, minorStatus: true } },
      shares: { select: { mentorId: true } },
      drafts: { where: { isMain: true }, take: 1 },
      threads: {
        orderBy: { anchor: "asc" },
        include: { replies: { orderBy: { createdAt: "asc" }, include: { author: { select: { name: true } } } } },
      },
    },
  });
  if (!doc || !parentCanSee(doc)) notFound();
  const html = doc.drafts[0]?.html || "";
  const n = countOf(htmlToText(html), doc.limitUnit);
  return (
    <div className="page stack-lg" style={{ gap: 16 }}>
      <Link className="link small" href={`/parent/${params.token}/writing`}>← All writing</Link>
      <div className="stack-sm" style={{ gap: 4 }}>
        <h1 className="page-title" style={{ fontSize: 32 }}>{doc.title}</h1>
        <span className="wr-limit">{kindLabel(doc.kind)}{doc.limitCount ? ` · limit ${doc.limitCount.toLocaleString()} ${unitLabel(doc.limitUnit)}` : ""}</span>
      </div>
      <div className="wr-desk">
        <div className="wr-paperwrap">
          <div className="wr-note">View only. This is the main draft.</div>
          {/* Stored HTML is cleaned to a few plain tags with no attributes (lib/writingRules.ts cleanHtml). */}
          <div className="wr-paper" dangerouslySetInnerHTML={{ __html: html }} />
          <div className="wr-count"><span>{n.toLocaleString()}{doc.limitCount ? ` / ${doc.limitCount.toLocaleString()}` : ""} {unitLabel(doc.limitUnit)}</span><span>Updated {fmtDateTime(doc.updatedAt)}</span></div>
        </div>
        <aside className="wr-rail">
          <h4>Comments ({doc.threads.length})</h4>
          {doc.threads.length === 0 && <p className="small text-muted">No comments yet.</p>}
          {doc.threads.map((t) => (
            <div key={t.id} className={`wr-th${t.resolvedAt ? " res" : ""}`} style={{ cursor: "default" }}>
              <span className="wr-quote">{t.quote}</span>
              {t.replies.map((r) => (
                <div key={r.id} className="wr-msg"><div className="who">{r.author.name}<span className="when">{fmtDateTime(r.createdAt)}</span></div><div className="tx">{r.body}</div></div>
              ))}
              {t.resolvedAt && <div className="wr-res">✓ Resolved</div>}
            </div>
          ))}
        </aside>
      </div>
    </div>
  );
}
