import { photoSet } from "@/lib/photo";
import { SchoolLogo } from "@/components/SchoolLogo";
import { paragraphs } from "@/lib/siteContent";
import type { PageValues } from "@/lib/siteContent";
import type { LogoMap } from "@/lib/schoolLogoKey";
import { focusPosition, stripFocus } from "@/lib/imageFocus";

// The senior team (Dec 2026 redesign): one person after another, photo on
// the left, then name, title, school (with its logo) and the full bio.
export type SeniorPerson = {
  name: string;
  title: string;
  school: string;
  creds: string;
  photo: string; // address without the focus point
  photoPosition: string; // CSS object-position from the focus point
  bio: string[];
};

export function seniorPeople(people: PageValues<"seniorTeam">["people"]): SeniorPerson[] {
  return people.map((p) => ({
    name: p.name,
    title: p.title,
    school: p.school,
    creds: p.creds,
    photo: stripFocus(p.photo),
    photoPosition: focusPosition(p.photo, "50% 20%"),
    bio: paragraphs(p.bio),
  }));
}

export function SeniorPeople({ people, logos }: { people: SeniorPerson[]; logos: LogoMap }) {
  return (
    <div>
      {people.map((p, i) => (
        <article key={i} className="person">
          <div className="person-photo">
            {p.photo && (
              // eslint-disable-next-line @next/next/no-img-element
              <img {...photoSet(p.photo, "(max-width: 760px) 100vw, 560px")} alt={`${p.name}, ${p.title || "MentorsMD senior team"}`} loading={i ? "lazy" : undefined} decoding="async" style={{ objectPosition: p.photoPosition }} />
            )}
          </div>
          <div>
            <h2>{p.name}</h2>
            {p.title && <p>{p.title}</p>}
            {p.school && (
              <div className="person-school">
                <SchoolLogo name={p.school} logos={logos} size={48} title={false} fallback={false} />
                <span>{p.school}</span>
              </div>
            )}
            <div className="person-bio">
              {p.bio.map((para, j) => <p key={j}>{para}</p>)}
            </div>
          </div>
        </article>
      ))}
    </div>
  );
}
