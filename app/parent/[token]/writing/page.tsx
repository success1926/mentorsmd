import Link from "next/link";
import { notFound } from "next/navigation";
import "@/app/styles/parent.css";
import { prisma } from "@/lib/prisma";
import { consentByViewToken } from "@/lib/minors";
import { fmtDateTime } from "@/lib/format";
import { tzOrDefault } from "@/lib/tz";
import { kindLabel, statusLabel } from "@/lib/writingRules";

export const dynamic = "force-dynamic";
export const metadata = { title: "Writing", robots: { index: false } };

// The parent page's Writing section: only when the student turned on
// "Let my parent read my writing" (Writing Room, under 18 with consent).
// Shared documents only; read-only (lib/writing.ts parentCanSee).
export default async function ParentWritingPage(props: { params: Promise<{ token: string }> }) {
  const params = await props.params;
  const consent = await consentByViewToken(params.token);
  if (!consent) notFound();
  const student = await prisma.user.findUnique({ where: { id: consent.userId }, select: { name: true, timeZone: true, writingParentView: true, minorStatus: true } });
  if (!student?.writingParentView || student.minorStatus !== "CONSENTED") notFound();
  const docs = await prisma.writingDoc.findMany({
    where: { studentId: consent.userId, deletedAt: null, shares: { some: {} } },
    orderBy: { updatedAt: "desc" },
    include: { shares: { include: { mentor: { select: { name: true } } } } },
  });
  const tz = tzOrDefault(student.timeZone);
  const first = student.name.split(" ")[0];
  return (
    <div className="pr">
      <section className="ar-painted is-rose pr-top">
        <Link href={`/parent/${params.token}`}>← Parent Page</Link>
        <h1>{first}&apos;s Writing</h1>
        <p>{first} chose to let you read their essays and their mentors&apos; comments. You can&apos;t edit or comment. Documents {first} keeps private don&apos;t show here.</p>
      </section>
      <ul className="pr-list">
        {docs.length === 0 && <li className="pr-none">Nothing shared yet.</li>}
        {docs.map((d) => {
          const s = statusLabel(d.status, { shared: true });
          return (
            <li key={d.id}>
              <Link className="pr-row" href={`/parent/${params.token}/writing/${d.id}`}>
                <span className="pr-row-t">
                  <b>{d.title}</b>
                  <small>{kindLabel(d.kind)}{d.school ? ` · ${d.school}` : ""} · with {d.shares.map((x) => x.mentor.name).join(", ")} · edited {fmtDateTime(d.updatedAt, { timeZone: tz })}</small>
                </span>
                <span className={`badge ${s.tone ? `badge-${s.tone}` : ""}`}>{s.text}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
