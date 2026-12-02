import Link from "next/link";
import { Icon, ICONS } from "@/components/ui";
import type { PageValues } from "@/lib/siteContent";

// "Your payment and safety, protected": a dark band, heading on the left and
// the points on the right, each opening for its details. Edited in Admin ->
// Website -> How it works; shown there and on the homepage. Icons follow
// each point's position.
const ICON_ORDER = [ICONS.lock, ICONS.cycle, ICONS.video, ICONS.shield, ICONS.clock];
type C = Pick<PageValues<"howItWorks">, "protectEyebrow" | "protectTitle" | "protectText" | "protectItems">;

export function SafetyBand({ c, id, more = "safety" }: { c: C; id?: string; more?: "safety" | "both" }) {
  return (
    <section id={id} className="dark-band safety-band anchor-target" data-dark>
      <div className="wrap safety-cols">
        <div className="safety-l">
          {c.protectEyebrow && <span className="eyebrow">{c.protectEyebrow}</span>}
          <h2 className="section-title">{c.protectTitle}</h2>
          {c.protectText && <p className="on-dark">{c.protectText}</p>}
          <div className="row-wrap">
            <Link href="/safety" className="btn btn-ghost-line">Read Our Safety Tips</Link>
            {more === "both" && <Link href="/community-guidelines" className="btn btn-ghost-line">Community Guidelines</Link>}
          </div>
        </div>
        <div>
          {c.protectItems.map((p, i) => (
            <details key={i} className="rule-details">
              <summary>
                <Icon d={ICON_ORDER[i % ICON_ORDER.length]} size={36} stroke={1.1} />
                <span>{p.title}</span>
                <em aria-hidden="true">Details</em>
              </summary>
              {p.body && <p>{p.body}</p>}
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
