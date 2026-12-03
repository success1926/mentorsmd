"use client";

import { photoSet } from "@/lib/photo";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { EmptyState, Rating, tintFor, initialsOf } from "@/components/ui";
import { SchoolLogo, ClientSchools } from "@/components/SchoolLogo";
import { MentorCardsMotion } from "@/components/Moments";
import { PauseButton } from "@/components/PauseButton";
import { paintFor } from "@/components/PaintFrame";
import { CompareToggle, CompareTray, compareSnapshot, useCompare } from "@/components/Compare";
import type { LogoMap } from "@/lib/schoolLogoKey";
import { BEST_FOR, SERVICES, credentialLine, labelFor, mentorRank, mentorStageTag, money } from "@/lib/options";
import { GUIDED_GROUPS, matchMentor, optionCount, pickCount, pickLabel, picksFrom, type GuidedKey, type MatchResult, type MatchableMentor, type Picks } from "@/lib/guidedMatch";

// Browse with guided match + compare (Nov 2026). The page (app/mentors/
// page.tsx) loads every listed mentor that passes the search box and any
// link-only filters; this component ranks them by the student's picks in
// the browser, so each tap is instant. Picks and sort are kept in the URL
// (?best=&service=&price=&sort=), so links, quick links and Back still work,
// and every change is still logged as a search by the page.

export type BrowseMentor = MatchableMentor & {
  id: string;
  name: string;
  credential: string | null;
  medicalSchool: string | null;
  cardSchool: string | null;
  summary: string | null;
  photoUrl: string | null;
  mentorStage: string | null;
  specialties: string[];
  clientSchools: string[];
  avgRating: number | null;
  reviewCount: number;
  hourlyRateCents: number | null;
  fromRateCents: number | null;
  totalPackages: number;
  createdAt: number;
  knownFor: string | null;
  roleTitles: string[];
  languages: string[];
};

const SORTS = [
  { value: "best", label: "Best Match" },
  { value: "rated", label: "Highest Rated" },
  { value: "low", label: "Price: Low to High" },
  { value: "high", label: "Price: High to Low" },
  { value: "new", label: "Newest" },
];

const PER_PAGE = [10, 20, 50];

function snapshot(m: BrowseMentor) {
  return compareSnapshot({ ...m, school: m.medicalSchool, packageCount: m.totalPackages, roleTypes: m.roleTitles });
}

// What each dropdown says while nothing is picked in it.
const ANY: Record<GuidedKey, string> = { best: "Anyone", service: "Anything", price: "Any Budget" };

// q: the search box's words. quick: the quick topic links. empty: shown
// instead of the list while no mentors are listed at all.
export function GuidedBrowse({ mentors, logos, q = "", quick, empty }: { mentors: BrowseMentor[]; logos: LogoMap; q?: string; quick?: React.ReactNode; empty?: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname() || "/mentors";
  const params = useSearchParams();
  const urlPicks = useMemo(() => picksFrom(params ?? new URLSearchParams()), [params]);
  const [picks, setPicks] = useState<Picks>(urlPicks);
  const [sort, setSort] = useState(params?.get("sort") || "best");
  // Mentors per page (10 / 20 / 50, ?per=) and which page (?page=).
  const per = PER_PAGE.includes(Number(params?.get("per"))) ? Number(params?.get("per")) : PER_PAGE[0];
  const pageParam = Math.max(1, Math.floor(Number(params?.get("page")) || 1));
  const compare = useCompare();

  // Back / forward and quick links change the URL: follow it.
  useEffect(() => {
    setPicks(urlPicks);
    setSort(params?.get("sort") || "best");
  }, [urlPicks, params]);

  // Keep compared mentors' stored details current.
  useEffect(() => {
    for (const m of mentors) if (compare.has(m.id)) compare.refresh(snapshot(m));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mentors]);

  function push(next: Picks, nextSort: string) {
    const p = new URLSearchParams(params?.toString() || "");
    for (const g of GUIDED_GROUPS) {
      p.delete(g.key);
      next[g.key].forEach((v) => p.append(g.key, v));
    }
    if (nextSort === "best") p.delete("sort");
    else p.set("sort", nextSort);
    // New picks or a new order start again from page 1.
    p.delete("page");
    const qs = p.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }
  function toggle(key: GuidedKey, value: string) {
    const cur = picks[key];
    const next = { ...picks, [key]: cur.includes(value) ? cur.filter((v) => v !== value) : [...cur, value] };
    setPicks(next);
    push(next, sort);
  }
  function clearAll() {
    const next = { best: [], service: [], price: [] };
    setPicks(next);
    push(next, sort);
  }
  function goTo(page: number, perPage = per) {
    const p = new URLSearchParams(params?.toString() || "");
    if (page <= 1) p.delete("page");
    else p.set("page", String(page));
    if (perPage === PER_PAGE[0]) p.delete("per");
    else p.set("per", String(perPage));
    const qs = p.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    document.querySelector(".gb-results")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  function changeSort(v: string) {
    setSort(v);
    push(picks, v);
  }

  const n = pickCount(picks);
  const rateOf = (m: BrowseMentor) => m.fromRateCents ?? Number.MAX_SAFE_INTEGER;
  const scored = mentors.map((m) => ({ m, r: matchMentor(m, picks) }));
  const order = (a: { m: BrowseMentor; r: MatchResult }, b: { m: BrowseMentor; r: MatchResult }) => {
    switch (sort) {
      case "rated":
        return (b.m.avgRating ?? 0) - (a.m.avgRating ?? 0) || b.m.reviewCount - a.m.reviewCount;
      case "low":
        return rateOf(a.m) - rateOf(b.m);
      case "high":
        return (b.m.fromRateCents ?? 0) - (a.m.fromRateCents ?? 0);
      case "new":
        return b.m.createdAt - a.m.createdAt;
      default: {
        // Best match: more groups met, then more picks met, then rating, then newest.
        const sa = (a.m.avgRating ?? 0) * Math.log2(2 + a.m.reviewCount);
        const sb = (b.m.avgRating ?? 0) * Math.log2(2 + b.m.reviewCount);
        return b.r.hit - a.r.hit || b.r.optionHits - a.r.optionHits || sb - sa || b.m.createdAt - a.m.createdAt;
      }
    }
  };
  scored.sort(order);
  const full = n ? scored.filter((x) => x.r.full) : scored;
  const partial = n ? scored.filter((x) => !x.r.full && x.r.hit > 0) : [];
  const hidden = n ? scored.filter((x) => x.r.hit === 0).length : 0;
  const pickedServices = picks.service;
  // One list across both groups, cut into pages.
  const listed = [...full.map((x) => ({ ...x, part: false })), ...partial.map((x) => ({ ...x, part: true }))];
  const pages = Math.max(1, Math.ceil(listed.length / per));
  const page = Math.min(pageParam, pages);
  const pageItems = listed.slice((page - 1) * per, page * per);
  const fullOnPage = pageItems.filter((x) => !x.part);
  const partialOnPage = pageItems.filter((x) => x.part);

  const title = !n ? `${mentors.length} ${mentors.length === 1 ? "Mentor" : "Mentors"}` : full.length ? `${full.length} Best ${full.length === 1 ? "Match" : "Matches"}` : "No Exact Matches";
  const sub = !n
    ? "Pick what you need above, or tick two or three mentors to compare."
    : full.length
      ? "These mentors cover everything you picked."
      : "Here are the closest mentors. Try removing a pick.";
  // Searching keeps the current picks and sort, and starts from page 1.
  const kept = Array.from(params?.entries() ?? []).filter(([k]) => k !== "q" && k !== "page");
  const clearSearch = () => {
    const p = new URLSearchParams(params?.toString() || "");
    p.delete("q");
    return `${pathname}${p.toString() ? `?${p}` : ""}`;
  };

  return (
    <div className="gb">
      {/* Search, what you need and the order, together in one bar. */}
      <form action="/mentors" method="get" className="finder" role="search" aria-label="Find a mentor">
        <div className="finder-q">
          <label htmlFor="finder-q">Search</label>
          <input id="finder-q" key={q} name="q" defaultValue={q} placeholder="Name, School or Keyword" />
        </div>
        {kept.map(([k, v], i) => <input key={`${k}-${v}-${i}`} type="hidden" name={k} value={v} />)}
        {GUIDED_GROUPS.map((g) => (
          <PickMenu key={g.key} label={g.title} hint={g.sub} any={ANY[g.key]} picked={picks[g.key].map((v) => pickLabel(g.key, v))}>
            {g.options.map((o) => {
              const on = picks[g.key].includes(o.value);
              const count = optionCount(mentors, g.key, o.value);
              return (
                <button key={o.value} type="button" className="finder-opt" aria-pressed={on} onClick={() => toggle(g.key, o.value)}>
                  <span className="finder-box" aria-hidden="true">✓</span>
                  {o.label}
                  <span className="guide-count" aria-label={`${count} ${count === 1 ? "mentor" : "mentors"}`}>{count}</span>
                </button>
              );
            })}
          </PickMenu>
        ))}
        <div>
          <label htmlFor="finder-sort">Sort By</label>
          <select id="finder-sort" value={sort} onChange={(e) => changeSort(e.target.value)}>
            {SORTS.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
          </select>
        </div>
        <button type="submit" className="btn btn-primary">Search</button>
      </form>

      {quick}

      {n > 0 && (
        <div className="row-wrap gb-picks">
          {GUIDED_GROUPS.flatMap((g) =>
            picks[g.key].map((v) => (
              <button key={g.key + v} type="button" className="filter-pill filter-pill-dark" onClick={() => toggle(g.key, v)} aria-label={`Remove ${pickLabel(g.key, v)}`}>
                {pickLabel(g.key, v)}
                <span aria-hidden="true">×</span>
              </button>
            )),
          )}
          <button type="button" className="link-btn" onClick={clearAll}>Clear All</button>
        </div>
      )}

      {empty ?? (
        <>
        {/* The large mentor panel: only before the student searches or picks, so results are never pushed down. */}
        {n === 0 && !q && page === 1 && listed.length > 0 && <Spotlight mentors={listed.map((x) => x.m)} logos={logos} />}

        <div className="gb-head gb-results">
          <div>
            <h2 className="gb-title" aria-live="polite">{title}</h2>
            <p>
              {q && (
                <>
                  Results for &ldquo;{q}&rdquo;. <Link href={clearSearch()} className="link" scroll={false}>Clear Search</Link>{" "}
                </>
              )}
              {sub}
            </p>
          </div>
          <p className="gb-pay">Buy hours at your mentor&apos;s rate and use them for calls and written work. Message or book a free 15-minute intro call first.</p>
        </div>

        {mentors.length === 0 ? (
          <EmptyState title="No mentors match that search." action={<Link href="/mentors" className="btn btn-primary">Show All Mentors</Link>}>
            Try a school, a topic like &quot;MMI&quot;, or browse everyone.
          </EmptyState>
        ) : (
          <>
            {fullOnPage.length > 0 && (
              <div className="gb-grid">
                <MentorCardsMotion>{fullOnPage.map((x, i) => <Card key={x.m.id} m={x.m} r={x.r} best={n > 0 && page === 1 && i === 0} picks={picks} logos={logos} />)}</MentorCardsMotion>
              </div>
            )}
            {partialOnPage.length > 0 && (
              <>
                <div className="gb-label">Also Worth a Look</div>
                <div className="gb-grid">
                  <MentorCardsMotion>{partialOnPage.map((x) => <Card key={x.m.id} m={x.m} r={x.r} best={false} picks={picks} logos={logos} />)}</MentorCardsMotion>
                </div>
              </>
            )}
            {hidden > 0 && page === pages && <div className="gb-label">{hidden} {hidden === 1 ? "mentor" : "mentors"} hidden · no match</div>}
            {listed.length > 0 && (
              <nav className="gb-pager" aria-label="Pages">
                <span>
                  Showing {(page - 1) * per + 1}–{Math.min(page * per, listed.length)} of {listed.length}
                </span>
                {pages > 1 && (
                  <span className="gb-pager-pages">
                    <button type="button" className="btn btn-sm" disabled={page <= 1} onClick={() => goTo(page - 1)}>‹ Back</button>
                    {Array.from({ length: pages }, (_, i) => i + 1).map((p) => (
                      <button key={p} type="button" className="btn btn-sm" aria-current={p === page ? "page" : undefined} onClick={() => goTo(p)}>{p}</button>
                    ))}
                    <button type="button" className="btn btn-sm" disabled={page >= pages} onClick={() => goTo(page + 1)}>Next ›</button>
                  </span>
                )}
                <label className="row" style={{ gap: 8 }}>
                  <span className="nowrap">Per Page</span>
                  <select className="input" style={{ marginBottom: 0, width: "auto", padding: "7px 32px 7px 12px" }} value={per} onChange={(e) => goTo(1, Number(e.target.value))}>
                    {PER_PAGE.map((v) => <option key={v} value={v}>{v}</option>)}
                  </select>
                </label>
              </nav>
            )}
          </>
        )}
        </>
      )}

      <CompareTray highlight={pickedServices} />
    </div>
  );
}

function Card({ m, r, best, picks, logos }: { m: BrowseMentor; r: MatchResult; best: boolean; picks: Picks; logos: LogoMap }) {
  const rank = mentorRank(m.mentorStage) || mentorStageTag(m.mentorStage);
  const cred = credentialLine(m.credential, m.mentorStage);
  const topRated = m.avgRating !== null && m.avgRating >= 4.8 && m.reviewCount >= 5;
  // Tags: picked services they cover first (highlighted), then their other
  // specialties, then who they're best for (picked ones highlighted).
  const hitServices = picks.service.filter((s) => r.groups.find((g) => g.key === "service")?.matched.includes(s)).map((s) => labelFor(SERVICES, s));
  const tags: { t: string; hit: boolean }[] = [
    ...hitServices.map((t) => ({ t, hit: true })),
    ...m.specialties.filter((s) => !hitServices.some((h) => h.toLowerCase() === s.toLowerCase())).map((t) => ({ t, hit: false })),
    ...m.bestFor.map((b) => ({ t: labelFor(BEST_FOR, b), hit: picks.best.includes(b) })),
  ];
  tags.sort((a, b) => Number(b.hit) - Number(a.hit));
  const shown = tags.slice(0, 7);
  const extra = tags.length - shown.length;
  const missing = r.groups.filter((g) => !g.hit).map((g) => g.short);

  return (
    <article className={`gb-card${best ? " is-best" : ""}`} data-flip-id={m.id}>
      <Link href={`/mentors/${m.id}`} className="gb-photo" aria-label={`${m.name}'s profile`}>
        {m.photoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img {...photoSet(m.photoUrl, "(max-width: 700px) 100vw, 440px", [384, 640])} alt="" loading="lazy" decoding="async" width={440} height={408} />
        ) : (
          <span className="avatar" style={{ background: tintFor(m.id) }}>{initialsOf(m.name)}</span>
        )}
        {best ? <span className="badge gb-flag">Best Match</span> : topRated ? <span className="badge gb-flag">Top Rated</span> : m.reviewCount === 0 ? <span className="badge gb-flag">New Mentor</span> : null}
      </Link>

      {m.summary && <p className="gb-bio">{m.summary}</p>}
      <div className="row-wrap gb-who">
        <Link href={`/mentors/${m.id}`} className="gb-name">{m.name}</Link>
        {m.reviewCount > 0 && <Rating avg={m.avgRating} count={m.reviewCount} />}
      </div>
      {(m.cardSchool || rank) && (
        <div className="gb-school">
          {m.cardSchool && <SchoolLogo name={m.cardSchool} logos={logos} size={44} title={false} />}
          <span>
            {m.cardSchool && <b>{m.cardSchool}</b>}
            {(cred || rank) && <small>{cred || rank}</small>}
          </span>
        </div>
      )}
      {r.total > 0 && (
        <span className="gb-why">
          <span className="gb-bars" aria-hidden="true">{r.groups.map((g) => <i key={g.key} className={g.hit ? "on" : ""} />)}</span>
          {r.full ? (r.total === 1 ? "Matches your picks" : `Matches all ${r.total} of your picks`) : `Matches ${r.hit} of ${r.total} · not ${missing.join(", ")}`}
        </span>
      )}
      {shown.length > 0 && (
        <>
          <div className="gb-exp">Expertise</div>
          <div className="row-wrap gb-tags">
            {shown.map((x) => <span key={x.t} className={`gb-tag${x.hit ? " is-hit" : ""}`}>{x.t}</span>)}
            {extra > 0 && <span className="gb-tag is-more">+{extra} More</span>}
          </div>
        </>
      )}
      <ClientSchools schools={m.clientSchools} logos={logos} size={26} max={8} />

      <div className="gb-side">
        <div className="gb-price">
          {m.fromRateCents ? (
            <span>
              {m.fromRateCents !== m.hourlyRateCents && <small>From </small>}
              <b>{money(m.fromRateCents)}</b>
              <small>/hr</small>
            </span>
          ) : <span />}
          <CompareToggle mentor={snapshot(m)} />
        </div>
        {(m.totalPackages > 0 || (m.fromRateCents && m.hourlyRateCents && m.fromRateCents !== m.hourlyRateCents)) && (
          <small className="gb-more">
            {[
              m.fromRateCents && m.hourlyRateCents && m.fromRateCents !== m.hourlyRateCents ? `${money(m.hourlyRateCents)} for a single hour` : "",
              m.totalPackages > 0 ? `${m.totalPackages} ${m.totalPackages === 1 ? "package" : "packages"}` : "",
            ].filter(Boolean).join(" · ")}
          </small>
        )}
        <div className="gb-acts">
          <Link href={`/mentors/${m.id}?intro=1`} className="btn btn-sm" aria-label={`Free Intro Call with ${m.name}`}>Free Intro Call</Link>
          <Link href={`/mentors/${m.id}`} className="btn btn-primary btn-sm" aria-label={`View Profile, ${m.name}`}>View Profile</Link>
        </div>
      </div>
    </article>
  );
}

// One dropdown in the bar: a button that opens a list you can tick several
// of. Closes with Esc, a click outside, or when focus leaves it.
function PickMenu({ label, hint, any, picked, children }: { label: string; hint: string; any: string; picked: string[]; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);
  return (
    <div
      ref={box}
      className="finder-menu"
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          setOpen(false);
          btn.current?.focus();
        }
      }}
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget as Node)) setOpen(false);
      }}
    >
      <span className="finder-label" id={`${id}-l`}>{label}</span>
      <button ref={btn} type="button" className="finder-btn" id={`${id}-b`} aria-labelledby={`${id}-l ${id}-b`} aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}>
        <span>{picked.length === 0 ? any : picked.length === 1 ? picked[0] : `${picked.length} Picked`}</span>
      </button>
      {open && (
        <div id={id} className="finder-pop" role="group" aria-labelledby={`${id}-l`}>
          <small>{hint}</small>
          {children}
        </div>
      )}
    </div>
  );
}

// The large panel above the list: one mentor at a time, changing every few
// seconds. It waits while the mouse or keyboard is on it, with the pause
// button, and for "reduce motion".
const SPOT_MS = 6000;

function Spotlight({ mentors, logos }: { mentors: BrowseMentor[]; logos: LogoMap }) {
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const [auto, setAuto] = useState(false);
  const box = useRef<HTMLElement>(null);
  const count = mentors.length;
  useEffect(() => setAuto(count > 1 && !window.matchMedia("(prefers-reduced-motion: reduce)").matches), [count]);
  useEffect(() => {
    if (!auto || paused) return;
    const t = setInterval(() => {
      if (document.hidden || box.current?.matches(":hover, :focus-within")) return;
      setI((x) => (x + 1) % count);
    }, SPOT_MS);
    return () => clearInterval(t);
  }, [auto, paused, count]);
  const m = mentors[i % count];
  const rank = credentialLine(m.credential, m.mentorStage) || mentorRank(m.mentorStage) || mentorStageTag(m.mentorStage);
  return (
    <section ref={box} className={`paint-frame paint-${paintFor(m.id)} spot`} aria-label="Featured mentor">
      <div className="spot-photo">
        {m.photoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={m.id} {...photoSet(m.photoUrl, "(max-width: 900px) 100vw, 720px", [384, 640])} alt={m.name} width={720} height={560} decoding="async" />
        ) : (
          <span className="avatar" style={{ background: tintFor(m.id) }}>{initialsOf(m.name)}</span>
        )}
      </div>
      <div key={m.id} className="spot-say">
        {m.summary && <p className="spot-bio">{m.summary}</p>}
        <b>{m.name}</b>
        {(m.cardSchool || rank) && (
          <div className="gb-school">
            {m.cardSchool && <SchoolLogo name={m.cardSchool} logos={logos} size={48} title={false} />}
            <span>
              {m.cardSchool && <b>{m.cardSchool}</b>}
              {rank && <small>{rank}</small>}
            </span>
          </div>
        )}
        <Link href={`/mentors/${m.id}`} className="btn btn-ghost-line" aria-label={`View Profile, ${m.name}`}>View Profile</Link>
      </div>
      {auto && <PauseButton paused={paused} onToggle={() => setPaused((p) => !p)} what="the featured mentors" />}
    </section>
  );
}
