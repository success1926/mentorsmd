import type { ReactNode } from "react";

// The top of every public page (Dec 2026 redesign): the small label and big
// heading on the left, the text (and a button) on the right.
export function PageTop({ eyebrow, title, children, top }: { eyebrow?: ReactNode; title: ReactNode; children?: ReactNode; top?: ReactNode }) {
  return (
    <div className="page-top">
      <div>
        {top}
        {eyebrow && <span className="eyebrow">{eyebrow}</span>}
        <h1>{title}</h1>
      </div>
      {children && <div className={`page-top-r${eyebrow || top ? " has-eyebrow" : ""}`}>{children}</div>}
    </div>
  );
}
