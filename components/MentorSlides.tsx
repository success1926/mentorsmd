"use client";

import { photoSet } from "@/lib/photo";
import { useState } from "react";
import Link from "next/link";
import { Rating, initialsOf, tintFor } from "@/components/ui";
import { ClientSchools, SchoolLogo } from "@/components/SchoolLogo";
import { PauseButton } from "@/components/PauseButton";
import { credentialLine, mentorRank, mentorStageTag, money } from "@/lib/options";
import type { LogoMap } from "@/lib/schoolLogoKey";

// Homepage featured mentors (Dec 2026 redesign): every listed mentor as a
// large slide in a row that moves sideways without end. New mentors join on
// their own. It pauses while the mouse or keyboard is on it and with the
// pause button; with "reduce motion" it's a row you scroll yourself.
export type SlideMentor = {
  id: string;
  name: string;
  photoUrl: string | null;
  summary: string | null;
  credential: string | null;
  mentorStage: string | null;
  cardSchool: string | null;
  clientSchools: string[];
  avgRating: number | null;
  reviewCount: number;
  hourlyRateCents: number | null;
  fromRateCents: number | null;
};

export function MentorSlides({ mentors, logos }: { mentors: SlideMentor[]; logos: LogoMap }) {
  const [paused, setPaused] = useState(false);
  if (!mentors.length) return null;
  // Half the track has to be wider than any screen, so short lists repeat.
  const half = Array.from({ length: Math.max(1, Math.ceil(4 / mentors.length)) }, () => mentors).flat();
  return (
    <>
      <div className={`slides${paused ? " is-paused" : ""}`} role="region" aria-label="Our mentors" tabIndex={0}>
        <div className="slides-track" style={{ ["--slides-time" as string]: `${half.length * 8}s` }}>
          {[...half, ...half].map((m, i) => <Slide key={i} m={m} logos={logos} copy={i >= mentors.length} />)}
        </div>
      </div>
      <div className="wrap slides-pause">
        <PauseButton paused={paused} onToggle={() => setPaused((p) => !p)} what="the mentor slideshow" />
      </div>
    </>
  );
}

// The second and later copies are decoration: hidden from screen readers and the keyboard.
function Slide({ m, logos, copy }: { m: SlideMentor; logos: LogoMap; copy: boolean }) {
  const rank = mentorRank(m.mentorStage) || mentorStageTag(m.mentorStage);
  const cred = credentialLine(m.credential, m.mentorStage) || rank;
  // One hour, not the cheaper package rate (same as the Browse cards).
  const rate = m.hourlyRateCents ?? m.fromRateCents;
  return (
    <article className="slide" aria-hidden={copy || undefined}>
      <div className="slide-photo" style={{ background: tintFor(m.id) }}>
        {m.photoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img {...photoSet(m.photoUrl, "(max-width: 700px) 80vw, 400px", [384, 640])} alt={copy ? "" : m.name} loading="lazy" decoding="async" width={520} height={520} />
        ) : (
          <span aria-hidden="true">{initialsOf(m.name)}</span>
        )}
      </div>
      <div className="slide-say">
        {m.summary && <blockquote>“{m.summary}”</blockquote>}
        <b>{m.name}</b>
        {cred && <p>{cred}</p>}
        {m.reviewCount > 0 && <Rating avg={m.avgRating} count={m.reviewCount} />}
        {m.cardSchool && (
          <div className="slide-school">
            <SchoolLogo name={m.cardSchool} logos={logos} size={38} title={false} fallback={false} />
            <span>{m.cardSchool}</span>
          </div>
        )}
        <ClientSchools schools={m.clientSchools} logos={logos} size={26} max={5} />
        <div className="slide-foot">
          {rate ? <span><strong>{money(rate)}/hr</strong></span> : null}
          <Link href={`/mentors/${m.id}`} className="link" tabIndex={copy ? -1 : undefined} aria-label={copy ? undefined : `View Profile, ${m.name}`}>
            View Profile →
          </Link>
        </div>
      </div>
    </article>
  );
}
