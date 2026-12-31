// The parts of a mentor's profile that never change while the page is open
// (the bio panel, then Known For, Admissions Experience, Credentials,
// Clinical & Research, Languages, Fun Fact, and the reviews list). They are
// rendered on the server and handed to ProfileClient, so the browser only
// runs code for the buttons and pop-ups. No hooks here.
import { Collapsible, EmptyState, Stars } from "@/components/ui";
import { ModerateReviewButton, ReportReviewButton } from "@/components/ReviewActions";
import { ClientSchools } from "@/components/SchoolLogo";
import { ADMISSIONS_ROLE_TYPES, LANGUAGE_LEVELS, STRONGEST_STAGES, labelFor } from "@/lib/options";
import { fmtMonth } from "@/lib/format";
import type { LogoMap } from "@/lib/schoolLogoKey";
import { profileBasics } from "./profileData";

type OffersLike = { packages: { service: string | null }[] };

// How many reviews show before "Show all reviews".
const REVIEWS_SHOWN = 4;

// Long text: the first part, with "Read more" for the rest. Splits between
// paragraphs where it can, otherwise at a word near `limit` characters.
function LongText({ text, className, limit = 600 }: { text: string; className?: string; limit?: number }) {
  const clean = text.trim();
  const paras = clean.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  let head = "";
  let rest = "";
  if (clean.length <= limit + 150 && paras.length <= 1) {
    head = clean;
  } else if (paras.length > 1) {
    // Whole paragraphs up to the limit (always at least the first).
    let n = 1;
    let len = paras[0].length;
    while (n < paras.length && len + paras[n].length <= limit) len += paras[n++].length;
    head = paras.slice(0, n).join("\n\n");
    rest = paras.slice(n).join("\n\n");
  } else {
    const cut = clean.lastIndexOf(" ", limit);
    const at = cut > limit / 2 ? cut : limit;
    head = `${clean.slice(0, at).trimEnd()}…`;
    rest = `…${clean.slice(at).trimStart()}`;
  }
  return (
    <div className="stack-sm">
      <p className={className}>{head}</p>
      {rest && (
        <Collapsible variant="inline" title="Read More">
          <p className={className}>{rest}</p>
        </Collapsible>
      )}
    </div>
  );
}

// The painted panel beside the photo: the bio and what they help with.
export function ProfileAbout({ seller, offers, reviews }: { seller: any; offers: OffersLike; reviews: { rating: number }[] }) {
  const { first, specialties } = profileBasics(seller, offers, reviews);
  return (
    <section id="pf-about" className="pf-about" aria-labelledby="about-title">
      <h2 id="about-title" className="sr-only">About {first}</h2>
      {seller.bio && <LongText text={seller.bio} className="pf-bio" limit={900} />}
      {specialties.length > 0 && (
        <div>
          <p className="pf-helps">What {first} Helps With</p>
          <div className="row-wrap pf-helps-tags">
            {specialties.map((t) => <span key={t}>{t}</span>)}
          </div>
        </div>
      )}
    </section>
  );
}

// One section: its label on the left, the content on the right.
function Sec({ id, label, children }: { id: string; label: React.ReactNode; children: React.ReactNode }) {
  return (
    <section id={`pf-${id}`} className="pf-sec" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>{label}</h2>
      <div>{children}</div>
    </section>
  );
}

export function ProfileBody({ seller, offers, reviews, logos = {} }: { seller: any; offers: OffersLike; reviews: { rating: number }[]; logos?: LogoMap }) {
  const { first, bestFor, roles, highlights, knownFor, languages, facts, clientSchools } = profileBasics(seller, offers, reviews);
  const stages: string[] = (seller.strongestStages || []).map((s: string) => labelFor(STRONGEST_STAGES, s));
  const experience = [
    ...roles.map((r) => ({ title: `${labelFor(ADMISSIONS_ROLE_TYPES, r.type)}${r.former ? " (Former)" : ""}`, sub: [r.place, r.years].filter(Boolean).join(" · ") })),
    ...(typeof seller.yearsAdvising === "number" ? [{ title: `${seller.yearsAdvising} ${seller.yearsAdvising === 1 ? "Year" : "Years"} Advising Applicants`, sub: "" }] : []),
    ...(typeof seller.applicantsSupported === "number" ? [{ title: `About ${seller.applicantsSupported} Applicants Supported`, sub: "" }] : []),
  ];
  return (
    <>
      {knownFor.length > 0 && (
        <Sec id="known" label="Known For">
          {knownFor.map((t, i) => <p key={i} className="pf-known">“{t}”</p>)}
        </Sec>
      )}

      {(facts.length > 0 || clientSchools.length > 0) && (
        <Sec id="facts" label="At a Glance">
          {facts.length > 0 && (
            <ul className="pf-facts">
              {facts.map((f) => (
                <li key={f.label}>
                  <b>{f.value}</b>
                  <span>{f.label}</span>
                </li>
              ))}
            </ul>
          )}
          {clientSchools.length > 0 && <ClientSchools schools={clientSchools} logos={logos} size={44} label={`${first}'s students got into:`} />}
        </Sec>
      )}

      {bestFor.length > 0 && (
        <Sec id="best" label="Best For">
          <div className="row-wrap gb-tags">
            {bestFor.map((t) => <span key={t} className="gb-tag">{t}</span>)}
          </div>
        </Sec>
      )}

      {(experience.length > 0 || stages.length > 0) && (
        <Sec id="experience" label="Admissions Experience">
          {experience.length > 0 && (
            <ul className="pf-list">
              {experience.map((e, i) => (
                <li key={i}>
                  <b>{e.title}</b>
                  {e.sub && <span className="text-secondary"> · {e.sub}</span>}
                </li>
              ))}
            </ul>
          )}
          {stages.length > 0 && (
            <p className="pf-strongest">
              <b>Strongest At:</b> {stages.join(", ")}
            </p>
          )}
        </Sec>
      )}

      {highlights.length > 0 && (
        <Sec id="credentials" label="Credentials & Highlights">
          <ul className="pf-list">
            {highlights.map((t, i) => (
              <li key={i}>
                <span className="pf-pre">{t}</span>
              </li>
            ))}
          </ul>
        </Sec>
      )}

      {(seller.specialtyInterest || seller.researchSummary) && (
        <Sec id="research" label="Clinical & Research">
          {seller.specialtyInterest && <p><b>Specialty Interest:</b> {seller.specialtyInterest}</p>}
          {seller.researchSummary && <LongText text={seller.researchSummary} className="text-secondary pf-longtext" />}
        </Sec>
      )}

      {languages.length > 0 && (
        <Sec id="languages" label="Languages">
          <ul className="pf-list">
            {languages.map((l) => (
              <li key={l.name}>
                <b>{l.name}</b> <span className="text-secondary">· {labelFor(LANGUAGE_LEVELS, l.level)}{l.canAdvise ? " · can advise in it" : ""}</span>
              </li>
            ))}
          </ul>
        </Sec>
      )}
      {seller.funFact && (
        <Sec id="fun" label="Fun Fact">
          <p className="pf-pre">{seller.funFact}</p>
        </Sec>
      )}
    </>
  );
}

type ReviewItem = { id: string; author: string; rating: number; createdAt: string | Date; bought?: string | null; comment?: string | null; mine?: boolean; removed?: boolean };
// The button under each review: Report for students and mentors, Remove for admins who handle flags.
type ReviewAction = "report" | "remove" | null;

function ReviewCard({ r, action }: { r: ReviewItem; action: ReviewAction }) {
  return (
    <div className="card stack-sm">
      <div className="between">
        <b>{r.author}</b>
        <span className="text-muted">{fmtMonth(r.createdAt, { timeZone: "UTC" })}</span>
      </div>
      <Stars value={r.rating} showValue={false} />
      {r.bought && <span className="text-muted small">Bought: {r.bought}</span>}
      {r.comment && <p className="pf-review-text">{r.comment}</p>}
      {r.removed && <span className="badge badge-danger" style={{ alignSelf: "flex-start" }}>Removed · Only Admins See This</span>}
      {action === "report" && !r.mine && <ReportReviewButton reviewId={r.id} author={r.author} />}
      {action === "remove" && <ModerateReviewButton reviewId={r.id} author={r.author} removed={!!r.removed} />}
    </div>
  );
}

// The reviews list: the newest few, then "Show all reviews" for the rest.
export function ReviewList({ reviews, first, action = null }: { reviews: ReviewItem[]; first: string; action?: ReviewAction }) {
  if (reviews.length === 0) return <EmptyState title="No Reviews Yet">{first} is new to MentorsMD.</EmptyState>;
  const shown = reviews.slice(0, REVIEWS_SHOWN);
  const rest = reviews.slice(REVIEWS_SHOWN);
  return (
    <>
      {shown.map((r) => <ReviewCard key={r.id} r={r} action={action} />)}
      {rest.length > 0 && (
        <Collapsible variant="row" title="Show All Reviews" count={reviews.length} bodyClassName="stack">
          {rest.map((r) => <ReviewCard key={r.id} r={r} action={action} />)}
        </Collapsible>
      )}
    </>
  );
}
