"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { usePageFade } from "@/components/Moments";
import { LogoMark } from "@/components/TopNav";
import { useFocusTrap } from "@/components/useFocusTrap";

// The look shared by the student, mentor and admin areas: a dark full-height
// menu on the left (a drawer with a ☰ button on phones and tablets), a slim
// bar with "Student / Home" and the account controls, and the page. The
// site's own top bar and footer are hidden on these pages (areas.css), so
// their links live in the account menu and the small line under the page.
// Used by components/AreaShell.tsx and components/admin/AdminShell.tsx.

// The painted strip behind the page title, for the main page of some sections (exact paths).
const STRIPS: Record<string, "lav" | "plum" | "rose" | "blue"> = {
  "/dashboard/notebook": "rose",
  "/calendar": "blue",
  "/credit": "plum",
  "/dashboard/availability": "blue",
  "/dashboard/payouts": "plum",
  "/dashboard/handbook": "blue",
  "/dashboard/offer-guide": "blue",
  "/admin/insights": "blue",
  "/admin/analytics": "plum",
  "/admin/writing": "rose",
};

export function AreaFrame({
  id,
  label,
  crumbs,
  side,
  foot,
  top,
  mainClassName,
  siteLinks,
  children,
}: {
  id: string; // "mentor" | "student" | "admin"
  label: string; // the menu's accessible name
  crumbs: (string | undefined)[];
  side: React.ReactNode;
  foot: React.ReactNode; // the person, at the bottom of the menu
  top: React.ReactNode; // right side of the bar
  mainClassName: string;
  siteLinks?: { href: string; label: string }[]; // the small line under the page
  children: React.ReactNode;
}) {
  const pathname = usePathname() || "/";
  const mainRef = useRef<HTMLDivElement>(null);
  const sideRef = useRef<HTMLElement>(null);
  usePageFade(mainRef, pathname); // moment 12 (lib/moments.ts)
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [pathname]);
  // Made wider than a tablet while the drawer is open: it's a normal menu again.
  useEffect(() => {
    const wide = window.matchMedia("(min-width: 961px)");
    const onChange = () => wide.matches && setOpen(false);
    wide.addEventListener("change", onChange);
    return () => wide.removeEventListener("change", onChange);
  }, []);
  useFocusTrap(sideRef, open, () => setOpen(false));
  const shown = crumbs.filter(Boolean);

  return (
    <div className={`area-shell area-${id}`}>
      <a href="#area-main" className="area-skip">Skip to Content</a>
      {open && <div className="area-scrim" onClick={() => setOpen(false)} aria-hidden="true" />}
      <nav ref={sideRef} id={`${id}-menu`} className={`area-side${open ? " is-open" : ""}`} aria-label={label}>
        <div className="area-side-head">
          <Link href="/" className="area-logo" aria-label="MentorsMD home">
            <LogoMark size={30} />
            <span>Mentors<b>MD</b></span>
          </Link>
          <button type="button" className="area-close" aria-label="Close menu" onClick={() => setOpen(false)}>×</button>
        </div>
        {side}
        <div className="area-foot">{foot}</div>
      </nav>
      <div className="area-body">
        <div className="area-top">
          <button type="button" className="area-burger" aria-label="Open menu" aria-expanded={open} aria-controls={`${id}-menu`} onClick={() => setOpen(true)}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
              <path d="M4 7h16M4 12h16M4 17h16" />
            </svg>
          </button>
          <span className="area-crumbs">{shown.join(" / ")}</span>
          <div className="area-top-right">{top}</div>
        </div>
        <div ref={mainRef} id="area-main" tabIndex={-1} className={`area-main ${mainClassName}`} data-strip={STRIPS[pathname]}>
          {children}
        </div>
        {siteLinks && siteLinks.length > 0 && (
          <nav className="area-site-links" aria-label="Website links">
            {siteLinks.map((l) => (
              <Link key={l.href} href={l.href}>{l.label}</Link>
            ))}
          </nav>
        )}
      </div>
    </div>
  );
}

// A small menu that opens from a button in the bar (<details>): closes after
// picking a page, on a click elsewhere, or on Escape.
export function AreaMenu({ label, button, className = "area-me", children }: { label: string; button: React.ReactNode; className?: string; children: React.ReactNode }) {
  const box = useRef<HTMLDetailsElement>(null);
  const pathname = usePathname();
  useEffect(() => box.current?.removeAttribute("open"), [pathname]);
  useEffect(() => {
    const away = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && box.current.removeAttribute("open");
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape" && box.current?.open) {
        box.current.removeAttribute("open");
        box.current.querySelector("summary")?.focus();
      }
    };
    document.addEventListener("click", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("click", away);
      document.removeEventListener("keydown", esc);
    };
  }, []);
  return (
    <details className={className} ref={box}>
      <summary aria-label={label}>{button}</summary>
      <div className="area-me-pop">{children}</div>
    </details>
  );
}
