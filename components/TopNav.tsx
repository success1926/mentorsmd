"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { clearAllDrafts } from "@/lib/formDraft";
import { usePathname } from "next/navigation";
import { useSession, signOut } from "next-auth/react";
import { markLoggedOutOnPurpose } from "@/components/SessionWatcher";
import { MENTOR_QUICK_LINKS, quickLinkHref } from "@/lib/options";
import { useNavStatus } from "@/components/NavStatus";
import { SwitchSideButton } from "@/components/SwitchSide";
import { MENTOR_NAV, previewHref } from "@/lib/mentorNav";
import { STUDENT_NAV } from "@/lib/studentNav";
import { initialsOf } from "@/lib/format";
import { useFocusTrap } from "@/components/useFocusTrap";

// The brand mark: a graduation cap whose tassel is a stethoscope.
// Same drawing as app/icon.svg (browser tab) - keep the two in step.
export function LogoMark({ size = 34 }: { size?: number }) {
  return (
    <svg className="logo-mark" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <path d="M17 28v10c0 8 30 8 30 0V28l-15 7z" fill="var(--cap-base, #5536D6)" />
      <path d="M32 7l28 14-28 14L4 21z" fill="var(--cap-top, #2B1F6B)" />
      <circle cx="32" cy="21" r="2.6" fill="#F07FA6" />
      <path d="M32 21l21 4.5V40" fill="none" stroke="#F07FA6" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="53" cy="46" r="5.5" fill="#F07FA6" />
      <circle cx="53" cy="46" r="2.2" fill="#fff" />
    </svg>
  );
}

export function Logo() {
  return (
    <Link href="/" className="logo" aria-label="MentorsMD home">
      <LogoMark />
      <span>Mentors<b>MD</b></span>
    </Link>
  );
}

type NavLink = { label: string; href: string };
// midHide: hidden on the bar at in-between (small laptop) widths so it
// fits on one line; always in the phone menu.
type MainLink = NavLink & { midHide?: boolean; reviews?: boolean };

// The general pages, in order (as on AdmitMD: a row of real pages).
// "Reviews" shows only when showReviews is on (root layout: once the review wall has enough to show).
const LOGGED_OUT_LINKS: MainLink[] = [
  { label: "Home", href: "/", midHide: true },
  { label: "Browse Mentors", href: "/mentors" },
  { label: "How It Works", href: "/how-it-works" },
  { label: "Senior Team", href: "/senior-team", midHide: true },
  { label: "Reviews", href: "/reviews", reviews: true },
  { label: "Become a Mentor", href: "/become-a-mentor" },
];
// Logged-in students: the pages for finding a mentor. Their own pages
// (packages, messages, calendar...) are in the student area sidebar,
// reached from the "Dashboard" button on the right.
const STUDENT_LINKS: MainLink[] = [
  { label: "Browse Mentors", href: "/mentors" },
  { label: "How It Works", href: "/how-it-works" },
  { label: "Reviews", href: "/reviews", reviews: true },
];
const OTHER_LINKS: MainLink[] = [{ label: "Browse Mentors", href: "/mentors" }];

const RIGHT_LINKS: Record<string, NavLink[]> = {
  // Students and mentors: one "Dashboard" button (drawn as a pill below);
  // everything else is in the area's sidebar (lib/studentNav.ts,
  // lib/mentorNav.ts). Mentors also get "View My Public Profile".
  BUYER: [{ label: "Dashboard", href: "/dashboard" }],
  SELLER: [{ label: "Dashboard", href: "/dashboard" }],
  ADMIN: [{ label: "Admin", href: "/admin" }],
  ADMIN_2FA: [{ label: "Finish Logging In", href: "/admin/verify" }],
  SELLER_2FA: [{ label: "Finish Logging In", href: "/two-step" }],
  BUYER_2FA: [{ label: "Finish Logging In", href: "/two-step" }],
};

const MENU: Record<string, NavLink[]> = {
  // The student area's pages (the same list as its sidebar, lib/studentNav.ts).
  BUYER: [...STUDENT_NAV.map((n) => ({ label: n.label, href: n.href })), { label: "Contact Us", href: "/contact" }],
  // The mentor area's pages (the same list as its sidebar).
  SELLER: [...MENTOR_NAV.map((n) => ({ label: n.label, href: n.href })), { label: "Contact Us", href: "/contact" }],
  ADMIN: [
    { label: "Admin", href: "/admin" },
    { label: "Team", href: "/admin/team" },
    { label: "Account Settings", href: "/account" },
  ],
  ADMIN_2FA: [{ label: "Finish Logging In", href: "/admin/verify" }],
  SELLER_2FA: [{ label: "Finish Logging In", href: "/two-step" }],
  BUYER_2FA: [{ label: "Finish Logging In", href: "/two-step" }],
};

const ROLE_LABEL: Record<string, string> = {
  BUYER: "Student Account",
  SELLER: "Mentor Account",
  ADMIN: "Admin",
  ADMIN_2FA: "Admin (Verification Needed)",
  SELLER_2FA: "Mentor Account (Verification Needed)",
  BUYER_2FA: "Student Account (Verification Needed)",
};

function LogoutIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <path d="M16 17l5-5-5-5" />
      <path d="M21 12H9" />
    </svg>
  );
}

// A deliberate log out (as opposed to timing out). Clears the "was
// logged in" marker first so no tab shows the inactivity message, and
// next-auth tells the other open tabs to log out too.
export function logOut(callbackUrl: string = "/") {
  markLoggedOutOnPurpose();
  clearAllDrafts();
  signOut({ callbackUrl });
}

function Chevron() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 9l6 6 6-6" />
    </svg>
  );
}

export function TopNav({ showReviews = false }: { showReviews?: boolean }) {
  const { data: session, status } = useSession();
  const pathname = usePathname() || "/";
  const role: string | undefined = (session?.user as any)?.role;
  const name = session?.user?.name || "";
  const [menuOpen, setMenuOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const drawerRef = useRef<HTMLDivElement>(null);
  // Phone menu: focus stays inside, Esc closes, the page behind doesn't scroll.
  useFocusTrap(drawerRef, drawerOpen, () => setDrawerOpen(false));
  const [scrolled, setScrolled] = useState(false);
  const [dark, setDark] = useState(false);
  // Unread badge (components/NavStatus.tsx, shared with the sidebars).
  const navInfo = { unread: useNavStatus()?.unread ?? 0 };

  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setMenuOpen(false);
        setDrawerOpen(false);
      }
    }
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  // Once the page is scrolled, the homepage shows the quick links row. The
  // bar turns dark while a dark band (anything marked data-dark: the dark
  // second half, form bands, the footer) is under it.
  useEffect(() => {
    let frame = 0;
    const check = () => {
      frame = 0;
      setScrolled(window.scrollY > 80);
      setDark(
        Array.from(document.querySelectorAll("[data-dark]")).some((el) => {
          const r = el.getBoundingClientRect();
          return r.height > 0 && r.top < 36 && r.bottom > 36;
        }),
      );
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(check);
    };
    check();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [pathname]);

  // Close menus on navigation. (A link to the page you're already on doesn't
  // change the address, so the menus also close on any link click below.)
  useEffect(() => {
    setMenuOpen(false);
    setDrawerOpen(false);
  }, [pathname]);

  const isHome = pathname === "/";
  const marketing = !session || role === "BUYER";
  // Quick links only on the homepage: /mentors has the same links as its own
  // filter row, so they aren't repeated up here.
  const showQuick = scrolled && marketing && isHome;
  const userId: string | undefined = (session?.user as any)?.id;
  const right = role ? RIGHT_LINKS[role] || [] : [];
  // Mentors: a simple bar (logo, View My Public Profile, account menu).
  const publicProfile = role === "SELLER" && userId ? previewHref(userId) : null;
  const badge = (href: string) =>
    (href === "/messages" || href === "/dashboard") && navInfo.unread > 0 ? (
      <span className="count-badge" aria-label={`${navInfo.unread} unread`}>{navInfo.unread > 99 ? "99+" : navInfo.unread}</span>
    ) : null;
  const menu = role ? MENU[role] || [] : [];
  const mainLinks = (!session ? LOGGED_OUT_LINKS : role === "BUYER" ? STUDENT_LINKS : role === "SELLER" ? [] : OTHER_LINKS).filter((l) => !l.reviews || showReviews);
  const mainActive = (href: string): "page" | undefined => (href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(href + "/")) ? "page" : undefined;
  // The Dashboard button stays highlighted anywhere in the student / mentor area.
  const inArea = ["/dashboard", "/orders", "/messages", "/calendar", "/credit", "/receipts", "/account"].some((p) => pathname === p || pathname.startsWith(p + "/"));
  const active = (href: string): "page" | undefined =>
    href === "/dashboard" && (role === "BUYER" || role === "SELLER") ? (inArea ? "page" : undefined) : (href === pathname || (href !== "/" && pathname.startsWith(href) && href !== "/dashboard") || (href === "/dashboard" && pathname === "/dashboard") ? "page" : undefined);

  return (
    <header className={`nav${dark ? " nav-dark" : ""}`}>
      <div className="nav-inner">
        <Logo />
        <nav aria-label="Main" className="nav-links">
          {mainLinks.map((l) => (
            <Link key={l.href} href={l.href} aria-current={mainActive(l.href)} className={l.midHide ? "nav-mid-hide" : undefined}>
              {l.label}
            </Link>
          ))}
        </nav>

        <div className="nav-right">
          {right.map((l) => l.href === "/dashboard" ? (
            <Link key={l.href} href={l.href} className="nav-pill hide-tablet" aria-current={active(l.href)} style={{ display: "inline-flex", alignItems: "center" }}>
              {l.label}
              {badge(l.href)}
            </Link>
          ) : (
            <Link key={l.href} href={l.href} className="hide-tablet" aria-current={active(l.href)} style={{ fontWeight: active(l.href) ? 600 : 400, color: active(l.href) ? "var(--nav-active)" : undefined, display: "inline-flex", alignItems: "center" }}>
              {l.label}
              {badge(l.href)}
            </Link>
          ))}

          {publicProfile && (
            <Link href={publicProfile} className="nav-pill hide-tablet">
              View My Public Profile
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M7 17L17 7M9 7h8v8" />
              </svg>
            </Link>
          )}

          {/* Logged out (or still checking): the buttons keep their place while
              the sign-in check runs, so the bar doesn't jump when they appear. */}
          {!session && (
            <>
              <Link href="/login" className="btn btn-ghost-line hide-tablet" aria-hidden={status === "loading" || undefined} tabIndex={status === "loading" ? -1 : undefined} style={status === "loading" ? { visibility: "hidden" } : undefined}>Log In</Link>
              <Link href="/signup" className="btn btn-primary hide-tablet" aria-hidden={status === "loading" || undefined} tabIndex={status === "loading" ? -1 : undefined} style={status === "loading" ? { visibility: "hidden" } : undefined}>
                Get Started
              </Link>
              {status !== "loading" && pathname !== "/signup" && (
                <Link href="/signup" className="btn btn-primary btn-sm nav-cta-phone">Get Started</Link>
              )}
            </>
          )}

          {session && (
            <div ref={menuRef} style={{ position: "relative" }} className="hide-tablet">
              <button className="acct-btn" aria-label="Account menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((o) => !o)}>
                <span className="avatar" style={{ background: role === "SELLER" ? "var(--pink-soft)" : "var(--tint-2)" }}>{initialsOf(name || "?")}</span>
                <Chevron />
              </button>
              {menuOpen && (
                <div className="acct-menu" onClick={(e) => (e.target as HTMLElement).closest("a") && setMenuOpen(false)}>
                  <div className="acct-menu-head">
                    <b style={{ fontSize: 16 }}>{name}</b>
                    <span className="text-secondary" style={{ fontSize: 14 }}>{ROLE_LABEL[role || ""] || ""}</span>
                  </div>
                  {menu.map((m) => (
                    <Link key={m.href + m.label} href={m.href} style={{ display: "flex", alignItems: "center" }}>{m.label}{badge(m.href)}</Link>
                  ))}
                  <SwitchSideButton />
                  <button onClick={() => logOut()} className="logout-item">
                    <LogoutIcon />
                    Log Out
                  </button>
                </div>
              )}
            </div>
          )}

          <button className="nav-burger" aria-label={drawerOpen ? "Close menu" : "Open menu"} aria-expanded={drawerOpen} onClick={() => setDrawerOpen(true)}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
              <path d="M4 7h16M4 12h16M4 17h16" />
            </svg>
          </button>
        </div>
      </div>

      {showQuick && (
        <nav aria-label="Quick links" className="nav-quick">
          <div className="nav-quick-inner">
            {MENTOR_QUICK_LINKS.map((q) => (
              <Link key={q.label} href={quickLinkHref(q)}>{q.label}</Link>
            ))}
          </div>
        </nav>
      )}

      {/* On the page itself, not inside the bar: inside it, anything on a higher
          layer than the bar (Compare tray, admin edit buttons) covers the menu. */}
      {drawerOpen && createPortal(
        <div ref={drawerRef} className="nav-drawer" role="dialog" aria-modal="true" aria-label="Menu" onClick={(e) => (e.target as HTMLElement).closest("a") && setDrawerOpen(false)}>
          <div className="between" style={{ marginBottom: 12 }}>
            <Logo />
            <button className="nav-burger" aria-label="Close menu" onClick={() => setDrawerOpen(false)} style={{ display: "inline-flex" }}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </div>
          {mainLinks.map((l) => (
            <Link key={l.href} href={l.href} aria-current={mainActive(l.href)}>{l.label}</Link>
          ))}
          {publicProfile && <Link href={publicProfile}>View My Public Profile</Link>}
          {right.map((l) => <Link key={"r" + l.href} href={l.href} style={{ display: "flex", alignItems: "center" }}>{l.label}{badge(l.href)}</Link>)}
          {menu
            .filter((m) => !right.some((r) => r.href === m.href))
            .map((m) => <Link key={"m" + m.href + m.label} href={m.href}>{m.label}</Link>)}
          {!session ? (
            <div className="stack" style={{ marginTop: 24 }}>
              <Link href="/signup" className="btn btn-primary btn-lg">Get Started</Link>
              <Link href="/login" className="btn btn-lg">Log In</Link>
            </div>
          ) : (
            <>
              <SwitchSideButton className="drawer-link" />
              <button className="drawer-link" onClick={() => logOut()} style={{ color: "var(--danger)", fontWeight: 600, display: "flex", alignItems: "center", gap: 10 }}>
                <LogoutIcon />
                Log Out
              </button>
            </>
          )}
        </div>,
        document.body,
      )}
    </header>
  );
}
