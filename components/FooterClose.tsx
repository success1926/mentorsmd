"use client";

import { usePathname } from "next/navigation";

// The closing line at the top of the dark footer ("Ready When You Are" and a
// button). The homepage and How it works have their own editable closing
// section, so the footer leaves it out there, and it only shows on public
// pages (not while signing in, and not in the student, mentor or admin areas).
const SHOWN_ON = ["/mentors", "/senior-team", "/become-a-mentor", "/reviews", "/contact", "/gift", "/community-guidelines", "/safety", "/terms", "/privacy", "/mentor-agreement", "/parental-consent", "/press"];
const NEVER = ["/become-a-mentor/join", "/gift/"];

export function FooterClose({ children }: { children: React.ReactNode }) {
  const p = usePathname() || "/";
  if (NEVER.some((n) => p.startsWith(n))) return null;
  if (!SHOWN_ON.some((s) => p === s || p.startsWith(s + "/"))) return null;
  return <>{children}</>;
}

export function CloseBand({ eyebrow, title, text, children }: { eyebrow?: string; title?: string; text?: string; children?: React.ReactNode }) {
  return (
    <div className="close-band">
      <div>
        {eyebrow && <span className="eyebrow">{eyebrow}</span>}
        {title && <h2>{title}</h2>}
        {text && <p>{text}</p>}
      </div>
      {children && <div className="close-band-acts">{children}</div>}
    </div>
  );
}
