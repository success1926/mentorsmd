"use client";

import { useReveal } from "@/components/Moments";
import { isSafeHref, isSafeImage } from "@/lib/siteContent";
import { focusPosition, stripFocus } from "@/lib/imageFocus";
import { logoFor } from "@/lib/schoolLogoKey";
import type { MarqueeSchool } from "@/components/SchoolMarquee";

// "Where our students have been accepted" (Homepage and Reviews): the
// schools from Admin -> Website -> Site settings as a still wall of logos
// (`max`: only the first ones; the homepage shows 12).
// They fade in once, one after another, the first time the wall is scrolled
// to (moment 15 in lib/moments.ts), and stay.
export function SchoolWall({ label, schools, max }: { label: string; schools: MarqueeSchool[]; max?: number }) {
  const [ref, state] = useReveal<HTMLUListElement>("scrollReveal", { hideBelowFold: true });
  const list = schools.filter((s) => s.name?.trim()).slice(0, max);
  if (!list.length) return null;
  return (
    <section className="school-wall" aria-label={label || "Schools"}>
      <div className="wrap">
        {label && <h2>{label}</h2>}
        <ul ref={ref} className={state === "rest" ? undefined : `is-${state}`}>
          {list.map((s, i) => {
            const logo = s.logo && isSafeImage(s.logo) ? s.logo : logoFor(null, s.name);
            const href = s.href && isSafeHref(s.href) ? s.href : "";
            const external = /^https?:/i.test(href);
            return (
              <li key={i} style={{ ["--i" as string]: i }}>
                {logo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={stripFocus(logo)} alt="" width={40} height={40} loading="lazy" style={{ objectPosition: focusPosition(logo) }} />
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
