import Link from "next/link";
import { PageTop } from "@/components/PageTop";
import { fmtDay } from "@/lib/format";

// Shows the text of a legal document written in Admin -> Legal. The
// format is deliberately simple (no HTML, so nothing can be injected):
//   ## Heading      a section heading (# works too)
//   - item          a bullet point
//   blank line      starts a new paragraph
type Block = { type: "h" | "p" | "ul"; lines: string[] };

function blocksOf(body: string): Block[] {
  const blocks: Block[] = [];
  for (const raw of body.replace(/\r\n/g, "\n").split("\n")) {
    const line = raw.trimEnd();
    const last = blocks[blocks.length - 1];
    if (!line.trim()) {
      blocks.push({ type: "p", lines: [] });
      continue;
    }
    if (/^#{1,3}\s+/.test(line)) {
      blocks.push({ type: "h", lines: [line.replace(/^#{1,3}\s+/, "")] });
    } else if (/^\s*[-*]\s+/.test(line)) {
      const item = line.replace(/^\s*[-*]\s+/, "");
      if (last?.type === "ul") last.lines.push(item);
      else blocks.push({ type: "ul", lines: [item] });
    } else if (last?.type === "p") {
      last.lines.push(line);
    } else {
      blocks.push({ type: "p", lines: [line] });
    }
  }
  return blocks.filter((b) => b.lines.length);
}

// The id of each heading, so the section list beside the text can link to it.
const headingId = (i: number) => `section-${i}`;

export function LegalBody({ body, ids = false }: { body: string; ids?: boolean }) {
  return (
    <div className="prose stack" style={{ gap: 14 }}>
      {blocksOf(body).map((b, i) =>
          b.type === "h" ? (
            <h2 key={i} id={ids ? headingId(i) : undefined} className="block-title legal-h">{b.lines[0]}</h2>
          ) : b.type === "ul" ? (
            <ul key={i} className="stack-sm text-secondary" style={{ paddingLeft: 20, lineHeight: 1.6, margin: 0 }}>
              {b.lines.map((l, j) => <li key={j}>{l}</li>)}
            </ul>
          ) : (
            <p key={i} className="text-secondary" style={{ lineHeight: 1.65, whiteSpace: "pre-wrap" }}>{b.lines.join("\n")}</p>
          )
      )}
    </div>
  );
}

const DOCS = [
  { href: "/terms", label: "Terms" },
  { href: "/privacy", label: "Privacy" },
  { href: "/mentor-agreement", label: "Mentor Agreement" },
  { href: "/parental-consent", label: "Parental Consent" },
  { href: "/community-guidelines", label: "Community Guidelines" },
];

// A whole legal page: the title and any opening lines at the top, links to
// the other documents, then the section list beside the text.
export function LegalPage({ title, version, publishedAt, body, current, eyebrow = "Legal" }: { title: string; version: number; publishedAt: Date | string | null; body: string | null; current: string; eyebrow?: string }) {
  const headings = blocksOf(body || "").map((b, i) => ({ b, i })).filter((x) => x.b.type === "h");
  return (
    <div className="wrap public-page">
      <PageTop eyebrow={eyebrow} title={title}>
        {version > 0 ? (
          <p>
            Version {version}
            {publishedAt ? ` · last updated ${fmtDay(publishedAt)}` : ""}
          </p>
        ) : null}
      </PageTop>
      <nav className="legal-tabs" aria-label="Legal documents">
        {DOCS.map((d) => (
          <Link key={d.href} href={d.href} aria-current={d.href === current ? "page" : undefined}>{d.label}</Link>
        ))}
      </nav>
      {body && (
        <div className={`legal-cols${headings.length < 2 ? " is-plain" : ""}`}>
          {headings.length > 1 && (
            <nav className="legal-toc" aria-label="Sections">
              {headings.map(({ b, i }) => <a key={i} href={`#${headingId(i)}`}>{b.lines[0]}</a>)}
            </nav>
          )}
          <LegalBody body={body} ids />
        </div>
      )}
    </div>
  );
}
