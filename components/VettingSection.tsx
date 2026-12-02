import Link from "next/link";
import { paragraphs } from "@/lib/siteContent";
import { Steps } from "@/components/Steps";
import type { PageValues } from "@/lib/siteContent";

// "Every mentor, vetted": a dark band with the heading and text, then the
// numbered points in columns. Used on /how-it-works (and on the homepage
// when its Layout shows it); the text is edited in Admin -> Website ->
// Homepage (defaults in lib/siteContent.ts).

type Vet = Pick<PageValues<"home">, "vetEyebrow" | "vetTitle" | "vetText" | "vetLink" | "vetItems">;

export function VettingSection({ c, id }: { c: Vet; id?: string }) {
  return (
    <section id={id} className="dark-band vet-band anchor-target" data-dark>
      <div className="wrap">
        {c.vetEyebrow && <span className="eyebrow">{c.vetEyebrow}</span>}
        <h2 className="section-title">{c.vetTitle}</h2>
        {paragraphs(c.vetText).map((t, i) => (
          <p key={i} className="on-dark vet-text">{t}</p>
        ))}
        {c.vetItems.length > 0 && <Steps steps={c.vetItems} />}
        {c.vetLink && (
          <Link href="/senior-team" className="btn btn-ghost-line vet-link">
            {c.vetLink.replace(/\s*→$/, "")}
          </Link>
        )}
      </div>
    </section>
  );
}
