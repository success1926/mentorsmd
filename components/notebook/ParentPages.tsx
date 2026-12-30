import Link from "next/link";
import "@/app/notebook.css";
import "@/app/styles/parent.css";
import { prisma } from "@/lib/prisma";
import { firstName, fmtDateTime } from "@/lib/format";
import { tzOrDefault } from "@/lib/tz";
import { typeLabel } from "@/lib/writingRules";
import { cleanHtml, parentCanSee, parentFiles } from "@/lib/writing";
import type { SheetData } from "@/lib/notebook/sheet";
import { TypeIcon } from "./icons";
import { PlainSheet } from "./PlainSheet";

// A parent's read-only copy of the Notebook: the files shared with a mentor, never "Only Me" ones (lib/writing.ts
// parentCanSee). `base` is where these pages live: /parent/<token>/writing for a student under 18 (the parent page they
// already have), /parent/notebook/<token> for an adult student's private link. The pages check the link first.

export async function ParentNotebook({ studentId, base, back }: { studentId: string; base: string; back?: string }) {
  const [student, files] = await Promise.all([
    prisma.user.findUnique({ where: { id: studentId }, select: { name: true, timeZone: true } }),
    parentFiles(studentId),
  ]);
  const tz = tzOrDefault(student?.timeZone);
  const first = firstName(student?.name || "Your student");
  return (
    <div className="pr">
      <section className="ar-painted is-rose pr-top">
        {back && <Link href={back}>← Parent Page</Link>}
        <h1>{first}&apos;s Notebook</h1>
        <p>{first} chose to let you read the files they share with their mentors. You can&apos;t change or comment on anything. Files {first} keeps private don&apos;t show here.</p>
      </section>
      <ul className="pr-list">
        {files.length === 0 && <li className="pr-none">Nothing shared yet.</li>}
        {files.map((d) => (
          <li key={d.id}>
            <Link className="pr-row" href={`${base}/${d.id}`}>
              <TypeIcon type={d.type} size={20} />
              <span className="pr-row-t"><b>{d.title}</b><small>{typeLabel(d.type)}{d.folder ? ` in ${d.folder}` : ""} · with {d.mentors.join(", ")} · edited {fmtDateTime(d.updatedAt, { timeZone: tz })}</small></span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

// null: this parent can't see it (the page answers "not found").
export async function ParentFile({ studentId, docId, base }: { studentId: string; docId: string; base: string }) {
  const doc = await prisma.writingDoc.findFirst({
    where: { id: docId, studentId, deletedAt: null },
    include: {
      student: { select: { timeZone: true, writingParentView: true, minorStatus: true } },
      shares: { select: { mentorId: true, mentor: { select: { name: true } } } },
      drafts: { where: { isMain: true }, take: 1 },
      threads: { where: { mentorId: { not: null } }, orderBy: { anchor: "asc" }, include: { replies: { orderBy: { createdAt: "asc" }, include: { author: { select: { name: true } } } } } },
    },
  });
  if (!doc || !parentCanSee(doc)) return null;
  const tz = tzOrDefault(doc.student.timeZone);
  const sheet = doc.drafts[0]?.sheet as SheetData | null | undefined;
  return (
    <div className="pr is-doc">
      <section className="ar-painted is-rose pr-top">
        <Link href={base}>← All Files</Link>
        <h1>{doc.title}</h1>
        <p>Read only · Shared with {doc.shares.map((s) => s.mentor.name).join(", ")} · Updated {fmtDateTime(doc.updatedAt, { timeZone: tz })}</p>
      </section>
      {doc.type === "SHEET" ? (sheet ? <PlainSheet sheet={sheet} label={doc.title} /> : null) : (
        <div className="nb-desk">
          <div className="wr-view" dangerouslySetInnerHTML={{ __html: cleanHtml(doc.drafts[0]?.html || "") }} />
          <aside className="nb-comments" aria-label="Comments">
            <h2>Comments</h2>
            {doc.threads.length === 0 && <p className="small text-muted">No comments yet.</p>}
            {doc.threads.map((t) => (
              <div key={t.id} className={`nb-thread${t.resolvedAt ? " done" : ""}`}>
                <blockquote>{t.quote}</blockquote>
                {t.replies.map((r) => <div key={r.id} className="nb-msg"><b>{r.author.name}</b> <small>{fmtDateTime(r.createdAt, { timeZone: tz })}</small><p>{r.body}</p></div>)}
                {t.resolvedAt && <small>Resolved</small>}
              </div>
            ))}
          </aside>
        </div>
      )}
    </div>
  );
}
