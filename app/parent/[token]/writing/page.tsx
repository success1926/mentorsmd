import Link from "next/link";
import { notFound } from "next/navigation";
import "@/app/writing.css";
import { prisma } from "@/lib/prisma";
import { consentByViewToken } from "@/lib/minors";
import { fmtDateTime } from "@/lib/format";
import { kindLabel, statusLabel } from "@/lib/writingRules";

export const dynamic = "force-dynamic";
export const metadata = { title: "Writing", robots: { index: false } };

// The parent page's Writing section: only when the student turned on
// "Let my parent read my writing" (Writing Room, under 18 with consent).
// Shared documents only; read-only (lib/writing.ts parentCanSee).
export default async function ParentWritingPage({ params }: { params: { token: string } }) {
  const consent = await consentByViewToken(params.token);
  if (!consent) notFound();
  const student = await prisma.user.findUnique({ where: { id: consent.userId }, select: { name: true, writingParentView: true, minorStatus: true } });
  if (!student?.writingParentView || student.minorStatus !== "CONSENTED") notFound();
  const docs = await prisma.writingDoc.findMany({
    where: { studentId: consent.userId, deletedAt: null, shares: { some: {} } },
    orderBy: { updatedAt: "desc" },
    include: { shares: { include: { mentor: { select: { name: true } } } } },
  });
  const first = student.name.split(" ")[0];
  return (
    <div className="page-mid stack-lg">
      <div className="stack-sm">
        <Link className="link small" href={`/parent/${params.token}`}>← Parent page</Link>
        <h1 className="page-title">{first}&apos;s writing</h1>
        <p className="lede">{first} chose to let you read their essays and their mentors&apos; comments. You can&apos;t edit or comment. Documents {first} keeps private don&apos;t show here.</p>
      </div>
      {docs.length === 0 ? (
        <p className="text-muted">Nothing shared yet.</p>
      ) : (
        <div className="wr-list">
          {docs.map((d) => {
            const s = statusLabel(d.status, { shared: true });
            return (
              <Link key={d.id} className="wr-row" href={`/parent/${params.token}/writing/${d.id}`}>
                <span className="t">{d.title}</span>
                <span className="m">{kindLabel(d.kind)}{d.school ? ` · ${d.school}` : ""} · with {d.shares.map((x) => x.mentor.name).join(", ")} · edited {fmtDateTime(d.updatedAt)}</span>
                <span className="r"><span className={`badge ${s.tone ? `badge-${s.tone}` : ""}`}>{s.text}</span></span>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
