import { SectionHead } from "@/components/ui";
import { isSafeHref, isSafeImage } from "@/lib/siteContent";
import { focusPosition, stripFocus } from "@/lib/imageFocus";
import { logoFor } from "@/lib/schoolLogoKey";
import type { MarqueeSchool } from "@/components/SchoolMarquee";

// Homepage, above How it works: the accepted schools as a still list in two columns, read top to bottom (Dec 2026;
// replaced the scrolling strip there). Same schools and heading as Admin -> Website -> Site settings. Reviews keeps
// the scrolling strip (components/SchoolMarquee.tsx).
export function SchoolColumns({ label, schools }: { label: string; schools: MarqueeSchool[] }) {
  const list = schools.filter((s) => s.name?.trim());
  if (!list.length) return null;
  return (
    <section className="home-section" aria-label={label || "Schools"}>
      <div className="wrap">
        {label && <SectionHead center title={label} />}
        <ul className={`school-cols${label ? " section-body" : ""}`} style={{ ["--rows" as string]: Math.ceil(list.length / 2) }}>
          {list.map((s, i) => {
            const logo = s.logo && isSafeImage(s.logo) ? s.logo : logoFor(null, s.name);
            const href = s.href && isSafeHref(s.href) ? s.href : "";
            const external = /^https?:/i.test(href);
            return (
              <li key={i}>
                {logo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={stripFocus(logo)} alt="" width={36} height={36} loading="lazy" style={{ objectPosition: focusPosition(logo) }} />
                ) : (
                  <span className="marquee-dot" aria-hidden="true" />
                )}
                {href ? <a href={href} {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}>{s.name}</a> : <span>{s.name}</span>}
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
