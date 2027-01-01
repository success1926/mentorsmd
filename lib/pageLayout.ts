// Admin -> Website -> (page) -> Layout: the sections of each editable page,
// in their built-in order. The owner can move them, hide them, change the
// space above them and add extra sections (text, photo with text, FAQ,
// call-to-action banner, video, logo strip).
//
// The layout is saved inside the page's SiteContent JSON under "layout"
// (no separate table). Checking and resolving it lives in lib/siteContent.ts
// (checkLayout); the public pages render it with
// components/website/PageSections.tsx. With nothing saved, every page shows
// its sections in exactly today's order.
//
// The ids below must match the `sections` map in each page's code. `fields`
// lists the page's own fields (lib/siteContent.ts) edited in that section,
// so the editor can group them and the site's Edit buttons can jump there.
// `editOn` sends the edit to another page's editor (e.g. How it works shows
// the vetting panel and questions from the Homepage).
//
// This file has no server-only code and imports only types, so the admin
// form can use it too.

import type { FieldDef } from "@/lib/siteContent";

export type Space = "less" | "more" | "most";
export const SPACES: Space[] = ["less", "more", "most"];
export const SPACE_OPTIONS: { id: "" | Space; label: string }[] = [
  { id: "", label: "Normal space above" },
  { id: "less", label: "Less space above" },
  { id: "more", label: "More space above" },
  { id: "most", label: "Much more space above" },
];

export type AddonType = "text" | "mediaText" | "faq" | "cta" | "video" | "logos";
export type LayoutItem = { id: string; type?: AddonType; hidden?: boolean; space?: Space; data?: Record<string, any> };
// keepVisible: can be moved but not hidden (other pages link to it).
// hiddenByDefault: starts hidden (until the owner turns it on in the
// Layout tab), e.g. a section another page already shows in full.
export type BuiltinSection = { id: string; label: string; fields: string[]; editOn?: { page: string; section: string; label: string }; keepVisible?: boolean; hiddenByDefault?: boolean };

const HOME_FIELDS = {
  hero: ["heroEyebrow", "heroTitle", "heroUnderline", "heroSub", "heroImage", "heroImageAlt", "heroPhotos", "searchPlaceholder", "quickTopics", "schoolsLabel", "schools"],
  vetting: ["vetEyebrow", "vetTitle", "vetText", "vetLink", "vetPhoto", "vetItems"],
  faq: ["faqTitle", "faq"],
};

// The scrolling school logo strips: their schools and headings are edited
// in Site settings, since the same list shows on more than one page.
const MENTOR_SCHOOLS_STRIP: BuiltinSection = {
  id: "schoolLogos",
  label: "Mentor school logos (scrolling strip)",
  fields: [],
  editOn: { page: "siteSettings", section: "mentorSchoolsTitle", label: "Site settings page" },
};

// "Where our students have been accepted": the wall of logos on Reviews.
const ACCEPTED_STRIP: BuiltinSection = {
  id: "accepted",
  label: "Where our students have been accepted (logos)",
  fields: [],
  editOn: { page: "siteSettings", section: "acceptedTitle", label: "Site settings page" },
};

// The homepage's wall of the same schools (Dec 2026). A new id, so a layout saved with the old "accepted"
// strip drops it and gets this in its built-in place, above How it works.
const ACCEPTED_LIST: BuiltinSection = { ...ACCEPTED_STRIP, id: "acceptedList", label: "Where our students have been accepted (logo wall)" };

export const PAGE_SECTIONS: Record<string, BuiltinSection[]> = {
  home: [
    { id: "hero", label: "Top of the page (headline, search, schools)", fields: HOME_FIELDS.hero },
    MENTOR_SCHOOLS_STRIP,
    // Order since the Dec 2 2026 redesign: where students got in, three
    // paths, How it works, the mentors, testimonials, then the dark second
    // half (senior team, safety, closing).
    ACCEPTED_LIST,
    { id: "paths", label: "Getting into med school is hard", fields: ["pathsEyebrow", "pathsTitle", "pathsUnderline", "pathsText", "paths"] },
    { id: "features", label: "How it works (rows with the phone slideshow)", fields: ["featuresEyebrow", "featuresTitle", "featuresUnderline", "features", "featuresButton", "featuresMoreLink"] },
    { id: "featured", label: "Featured mentors (slideshow)", fields: ["featuredEyebrow", "featuredTitle", "featuredLink"] },
    { id: "testimonials", label: "Testimonials", fields: ["testimonialsEyebrow", "testimonialsTitle", "testimonials"] },
    { id: "team", label: "Senior team cards", fields: [], editOn: { page: "seniorTeam", section: "people", label: "Senior team page" } },
    { id: "safety", label: "Payment and safety", fields: [], editOn: { page: "howItWorks", section: "protection", label: "How it works page" } },
    // Vetting and questions are shown in full on How it works; the
    // homepage links there from the How it works rows instead (Nov 2026
    // streamlining). Both can be turned back on in the Layout tab.
    { id: "vetting", label: "How we vet mentors", fields: HOME_FIELDS.vetting, hiddenByDefault: true },
    { id: "faq", label: "Frequently asked questions", fields: HOME_FIELDS.faq, hiddenByDefault: true },
    { id: "cta", label: "Final call to action", fields: ["ctaEyebrow", "ctaTitle", "ctaText", "ctaButton"] },
  ],
  howItWorks: [
    { id: "intro", label: "Intro and picture", fields: ["eyebrow", "title", "intro", "image", "imageAlt"] },
    { id: "steps", label: "Steps", fields: ["stepsEyebrow", "stepsTitle", "steps"] },
    { id: "vetting", label: "Every mentor, vetted", fields: [], editOn: { page: "home", section: "vetting", label: "Homepage" } },
    { id: "protection", label: "Payment protection & safety", fields: ["protectEyebrow", "protectTitle", "protectText", "protectItems"] },
    { id: "faq", label: "Frequently asked questions", fields: [], editOn: { page: "home", section: "faq", label: "Homepage" } },
    { id: "cta", label: "Final call to action", fields: ["ctaTitle", "ctaText"] },
  ],
  seniorTeam: [
    { id: "intro", label: "Intro", fields: ["title", "intro"] },
    { id: "people", label: "People", fields: ["people"] },
    { id: "trainedAt", label: "“Trained at” school logos (scrolling strip)", fields: [], editOn: { page: "siteSettings", section: "trainedAtTitle", label: "Site settings page" } },
    { id: "cta", label: "Bottom box", fields: ["ctaTitle", "ctaText", "ctaButton"] },
  ],
  becomeMentor: [
    { id: "intro", label: "Intro and picture", fields: ["eyebrow", "title", "intro", "image", "imageAlt", "applyButton"] },
    MENTOR_SCHOOLS_STRIP,
    { id: "perks", label: "Perks", fields: ["perks"] },
    // "How to join" (was its own box, id "how") is the top of the
    // application section since Nov 2026; a saved "how" entry is dropped.
    { id: "apply", label: "How to join and the application form", fields: ["applyTitle", "applyText", "howTitle", "steps", "inviteNote"], keepVisible: true },
  ],
  reviews: [
    { id: "intro", label: "Intro and rating summary", fields: ["title", "intro"] },
    { id: "wall", label: "Reviews (or the “no reviews yet” box)", fields: ["emptyTitle", "emptyText"] },
    ACCEPTED_STRIP,
  ],
  press: [
    { id: "intro", label: "Intro", fields: ["title", "intro"] },
    { id: "items", label: "Press mentions", fields: ["items", "emptyText"] },
    { id: "contact", label: "Press questions box", fields: ["contactTitle", "contactText"] },
  ],
  contact: [
    { id: "intro", label: "Intro", fields: ["title", "intro", "mentorTitle", "mentorIntro"] },
    { id: "details", label: "Email and phone", fields: ["email", "phone"] },
    { id: "form", label: "Message form", fields: ["formTitle", "formIntro", "formSuccess"] },
    // One "Other questions" box under the form (Nov 2026; it was two boxes,
    // "orderBox" and "mentorBox": a saved "mentorBox" entry is simply dropped).
    { id: "orderBox", label: "Other questions box (order help, mentor applications)", fields: ["orderTitle", "orderText", "mentorBoxTitle", "mentorBoxBefore", "mentorBoxLink", "mentorBoxAfter"] },
  ],
};

export const sectionsFor = (page: string): BuiltinSection[] => (Object.prototype.hasOwnProperty.call(PAGE_SECTIONS, page) ? PAGE_SECTIONS[page] : []);
export const hasLayout = (page: string) => sectionsFor(page).length > 0;
export const defaultItem = (s: BuiltinSection): LayoutItem => (s.hiddenByDefault ? { id: s.id, hidden: true } : { id: s.id });
export const defaultLayout = (page: string): LayoutItem[] => sectionsFor(page).map(defaultItem);

// Added sections: at most this many per page; ids look like "x-k3j9a2".
export const MAX_ADDONS = 20;
export const ADDON_ID = /^x-[a-z0-9]{4,16}$/;
export const newAddonId = () => `x-${Math.random().toString(36).slice(2, 10).padEnd(6, "0")}`;

// ---- added section types ----------------------------------------------------
// Their fields use the same types (and the same checks) as the page fields.
const t = (label: string, max: number, help?: string): FieldDef => ({ type: "text", label, default: "", max, help });
const lt = (label: string, max: number, help?: string): FieldDef => ({ type: "longtext", label, default: "", max, help });
const ln = (label: string, help?: string): FieldDef => ({ type: "link", label, default: "", max: 500, help });
const img = (label: string, help?: string): FieldDef => ({ type: "image", label, default: "", max: 600, help });

export const ADDON_TYPES: Record<AddonType, { label: string; help: string; fields: Record<string, FieldDef> }> = {
  text: {
    label: "Text",
    help: "A heading and a few paragraphs.",
    fields: { title: t("Heading", 120), body: lt("Text", 4000, "Each line break starts a new paragraph.") },
  },
  mediaText: {
    label: "Photo with text",
    help: "A photo beside a heading, text and an optional button.",
    fields: {
      image: img("Photo"),
      side: { type: "choice", label: "Photo side", default: "left", max: 10, options: [{ value: "left", label: "Photo on the left" }, { value: "right", label: "Photo on the right" }] },
      title: t("Heading", 120),
      body: lt("Text", 2000, "Each line break starts a new paragraph."),
      buttonLabel: t("Button label (optional)", 40),
      buttonHref: ln("Button opens", "A page on this site (/mentors) or a full https:// address."),
    },
  },
  faq: {
    label: "Questions (FAQ)",
    help: "Questions that open to show the answer.",
    fields: {
      title: t("Heading", 120),
      items: {
        type: "list",
        label: "Questions",
        itemLabel: "Question",
        fields: { question: t("Question", 200), answer: lt("Answer", 1500) },
        default: [],
        maxItems: 20,
      },
    },
  },
  cta: {
    label: "Call-to-action banner",
    help: "A coloured banner with a heading, text and a button.",
    fields: {
      title: t("Heading", 120),
      text: lt("Text", 400),
      buttonLabel: t("Button label", 40),
      buttonHref: ln("Button opens", "A page on this site (/mentors) or a full https:// address."),
    },
  },
  video: {
    label: "Video (YouTube or Vimeo)",
    help: "Paste a YouTube or Vimeo link. Only those two sites are allowed.",
    fields: {
      title: t("Heading (optional)", 120),
      url: ln("YouTube or Vimeo link", "For example https://www.youtube.com/watch?v=… or https://vimeo.com/…"),
      caption: lt("Text under the video (optional)", 400),
    },
  },
  logos: {
    label: "Logo strip",
    help: "A row of logos, e.g. schools or partners.",
    fields: {
      label: t("Small label above (optional)", 80),
      logos: {
        type: "list",
        label: "Logos",
        itemLabel: "Logo",
        fields: { image: img("Logo"), name: t("Name (read aloud by screen readers)", 80) },
        default: [],
        maxItems: 16,
      },
    },
  },
};
export const isAddonType = (x: unknown): x is AddonType => typeof x === "string" && Object.prototype.hasOwnProperty.call(ADDON_TYPES, x);

// The section's name in the editor and on the Edit buttons.
export function sectionLabel(page: string, item: Pick<LayoutItem, "id" | "type">): string {
  const b = sectionsFor(page).find((s) => s.id === item.id);
  if (b) return b.label;
  return item.type && isAddonType(item.type) ? ADDON_TYPES[item.type].label : "Section";
}

// ---- video links ----------------------------------------------------------
// Only YouTube and Vimeo, turned into their privacy-friendly player
// addresses (youtube-nocookie.com; Vimeo with "do not track").
export function videoEmbedUrl(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:") return null;
  const host = u.hostname.toLowerCase().replace(/^www\./, "").replace(/^m\./, "");
  const yt = /^[A-Za-z0-9_-]{11}$/;
  if (host === "youtube.com" || host === "youtube-nocookie.com") {
    let id = "";
    if (u.pathname === "/watch") id = u.searchParams.get("v") || "";
    else {
      const m = /^\/(?:embed|shorts|live)\/([^/]+)\/?$/.exec(u.pathname);
      if (m) id = m[1];
    }
    return yt.test(id) ? `https://www.youtube-nocookie.com/embed/${id}` : null;
  }
  if (host === "youtu.be") {
    const id = u.pathname.slice(1).replace(/\/$/, "");
    return yt.test(id) ? `https://www.youtube-nocookie.com/embed/${id}` : null;
  }
  if (host === "vimeo.com" || host === "player.vimeo.com") {
    const m = /^\/(?:video\/)?(\d{1,12})(?:\/([0-9a-f]{6,20}))?\/?$/.exec(u.pathname);
    if (!m) return null;
    const hash = m[2] || u.searchParams.get("h") || "";
    return `https://player.vimeo.com/video/${m[1]}?dnt=1${/^[0-9a-f]{6,20}$/.test(hash) ? `&h=${hash}` : ""}`;
  }
  return null;
}
