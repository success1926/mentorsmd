// Admin -> Website: every editable piece of text and every photo on the
// public pages, with its built-in default. The defaults ARE today's site:
// with nothing saved in the database (the SiteContent table), every page
// looks exactly as it did before the editor existed.
//
// Field types:
//  - text      one line
//  - longtext  several lines; each line break starts a new paragraph (or
//              a new line in headings)
//  - link      a page on this site ("/mentors?...") or a full https:// address
//  - image     a photo address, with an optional focus point (#fp=x,y)
//  - lines     a simple list, one item per line (schools, tags, steps)
//  - list      a list of cards, each with its own fields (add/remove/reorder)
//  - choice    one of a few fixed options (added sections, Site settings)
//
// Pages with sections (lib/pageLayout.ts) also store a "layout": the order
// of their sections, which are hidden, the space above each, and any added
// sections. It is checked by checkLayout below.
//
// This file has no server-only code, so the admin form can use it too.
// Loading and saving lives in lib/siteContentStore.ts.

import { MENTOR_SCHOOLS, PHOTOS, SENIOR_TEAM, TESTIMONIALS } from "@/lib/content";
import { parseFocus, stripFocus, withFocus } from "@/lib/imageFocus";
import { GUIDE_DEFAULTS } from "@/lib/offerGuideContent";
import { HANDBOOK_DEFAULTS } from "@/lib/handbookContent";
import { FORMATS } from "@/lib/options";
import { ADDON_ID, ADDON_TYPES, MAX_ADDONS, SPACES, defaultItem, defaultLayout, isAddonType, sectionsFor, videoEmbedUrl, type LayoutItem } from "@/lib/pageLayout";

type Base = { label: string; help?: string; section?: string };
export type TextDef = Base & { type: "text" | "longtext"; default: string; max: number; required?: boolean };
export type LinkDef = Base & { type: "link"; default: string; max: number; required?: boolean };
export type ImageDef = Base & { type: "image"; default: string; max: number };
export type LinesDef = Base & { type: "lines"; default: string[]; max: number; maxItems: number };
export type ChoiceDef = Base & { type: "choice"; default: string; max: number; options: { value: string; label: string }[] };
export type ScalarDef = TextDef | LinkDef | ImageDef | LinesDef | ChoiceDef;
type ScalarValue<F> = F extends LinesDef ? string[] : string;
export type ItemValue<I extends Record<string, ScalarDef>> = { [K in keyof I]: ScalarValue<I[K]> };
export type ListDef<I extends Record<string, ScalarDef> = Record<string, ScalarDef>> = Base & {
  type: "list";
  itemLabel: string;
  fields: I;
  default: ItemValue<I>[];
  maxItems: number;
};
export type FieldDef = ScalarDef | ListDef<any>;
export type ValueOf<F> = F extends ListDef<infer I extends Record<string, ScalarDef>> ? ItemValue<I>[] : ScalarValue<F>;

// ---- field builders -------------------------------------------------------
type Opts = { help?: string; max?: number; required?: boolean };
const text = (label: string, def: string, o: Opts = {}): TextDef => ({ type: "text", label, default: def, max: o.max ?? 200, help: o.help, required: o.required });
const long = (label: string, def: string, o: Opts = {}): TextDef => ({ type: "longtext", label, default: def, max: o.max ?? 2000, help: o.help, required: o.required });
const link = (label: string, def: string, o: Opts = {}): LinkDef => ({ type: "link", label, default: def, max: 500, help: o.help, required: o.required });
const image = (label: string, def: string, help?: string): ImageDef => ({ type: "image", label, default: def, max: 600, help });
const lines = (label: string, def: string[], o: { help?: string; max?: number; maxItems?: number } = {}): LinesDef => ({
  type: "lines",
  label,
  default: def,
  max: o.max ?? 200,
  maxItems: o.maxItems ?? 30,
  help: o.help,
});
const choice = (label: string, def: string, options: { value: string; label: string }[], help?: string): ChoiceDef => ({ type: "choice", label, default: def, max: 20, options, help });
function list<I extends Record<string, ScalarDef>>(label: string, itemLabel: string, fields: I, def: ItemValue<I>[], o: { help?: string; maxItems?: number } = {}): ListDef<I> {
  return { type: "list", label, itemLabel, fields, default: def, maxItems: o.maxItems ?? 30, help: o.help };
}
// Tags a group of fields with the section heading they appear under in the form.
function section<F extends Record<string, FieldDef>>(title: string, fields: F): F {
  for (const f of Object.values(fields)) f.section = title;
  return fields;
}

// A list of schools for a scrolling logo strip (Site settings).
const schoolList = (label: string, help: string, defaults: { name: string; logo: string; href: string }[] = []) =>
  list(
    label,
    "School",
    {
      name: text("School name", "", { max: 80, required: true }),
      logo: image("Logo", "", "Optional. A square logo on a see-through or white background looks best. Without a logo a small dot shows instead."),
      href: link("Link (optional)", "", { help: "Clicking the school opens this, e.g. the school's website. Leave blank for no link." }),
    },
    defaults,
    { maxItems: 30, help },
  );

// "50% 15%" (the old photoPosition) -> a focus point on the address.
function positionToFocus(url: string, pos?: string) {
  const m = /^(\d+(?:\.\d+)?)%\s+(\d+(?:\.\d+)?)%$/.exec((pos || "").trim());
  return m ? withFocus(url, { x: Number(m[1]), y: Number(m[2]) }) : url;
}

// ---- the pages ------------------------------------------------------------
export const SITE_PAGES = {
  home: {
    label: "Homepage",
    path: "/",
    fields: {
      ...section("Hero (top of the page)", {
        heroEyebrow: text("Small label above the headline", "Medical School Admissions Mentors", { max: 60, help: "Says what the site is, for readers and search engines." }),
        heroTitle: text("Headline", "Your White Coat Starts Here", { required: true }),
        heroUnderline: text("Underlined words in the headline", "Starts Here", { max: 60, help: "Words from the headline that get the hand-drawn line under them. Leave blank for none." }),
        heroSub: long("Text under the headline", "One-on-one help from med students, residents, gap-year students and more, every one vetted by our senior team, with personal statements, secondaries, MMI and interview prep, MCAT strategy and school lists.", { max: 400 }),
        heroImage: image("Picture under the headline", PHOTOS.hero, "Shown centered in the painted lavender panel. Remove it to hide the panel."),
        heroImageAlt: text("What the picture shows (read aloud by screen readers)", "Medical students in white coats celebrating at their white coat ceremony", { max: 160 }),
        heroPhotos: list(
          "More pictures (they fade in one after another)",
          "Picture",
          { photo: image("Picture", ""), alt: text("What the picture shows (read aloud by screen readers)", "", { max: 160 }) },
          [
            { photo: "/images/home/ceremony-1.jpg#fp=50,20", alt: "A student smiling while being helped into a white coat on stage" },
            { photo: "/images/home/ceremony-2.jpg", alt: "Students in white coats reading an oath together in a concert hall" },
            { photo: "/images/home/ceremony-3.jpg", alt: "A student being helped into a white coat in front of their class" },
            { photo: "/images/home/ceremony-4.jpg", alt: "Students in white coats raising their right hands for an oath" },
          ],
          { maxItems: 8, help: "Shown after the picture above. Remove them all to show only that one." },
        ),
        searchPlaceholder: text("Search box hint", "Search by Topic, School or Exam"),
        quickTopics: list(
          "Popular topics",
          "Topic",
          { label: text("Label", "", { max: 40, required: true }), href: link("Opens", "/mentors", { required: true }) },
          [
            { label: "Personal Statement", href: "/mentors?service=PERSONAL_STATEMENT" },
            { label: "Secondaries", href: "/mentors?service=SECONDARIES" },
            { label: "Interviews", href: "/mentors?service=MMI&service=TRADITIONAL_INTERVIEW" },
            { label: "MCAT", href: "/mentors?service=MCAT" },
            { label: "Reapplying", href: "/mentors?best=REAPPLICANT" },
          ],
          { maxItems: 8, help: "Shown as links under the search box, after “Popular:”." },
        ),
      }),
      ...section("Our mentors study at", {
        schoolsLabel: text("Label", "Our Mentors Study At", { max: 60 }),
        schools: lines("Schools", MENTOR_SCHOOLS, { max: 80, maxItems: 20, help: "One school per line. The strip is hidden when the list is empty. Use only schools your current mentors actually attend." }),
      }),
      ...section("“Getting into med school is hard”", {
        pathsEyebrow: text("Small label", "Why MentorsMD", { max: 40 }),
        pathsTitle: long("Heading", "Getting Into Medical School Is Hard.\nYou Don't Have to Do It Alone", { max: 200, help: "A line break starts a new line." }),
        pathsUnderline: text("Underlined words in the heading", "Do It Alone", { max: 60, help: "Leave blank for none." }),
        pathsText: long("Text", "The process is long, competitive and hard to read from the outside. MentorsMD pairs you with people who were admitted recently and know what works now.", { max: 600 }),
        paths: list(
          "Path cards",
          "Card",
          {
            title: text("Title", "", { max: 80, required: true }),
            body: long("Text", "", { max: 300 }),
            photo: image("Photo", "", "Optional. Without a photo the card shows the painted color only."),
            button: text("Link label", "Find a Mentor", { max: 40 }),
            href: link("Button opens", "/mentors", { required: true }),
            tag: text("Small label on the note (optional)", "", { max: 30 }),
            points: lines("Note on the photo (optional)", [], { max: 120, maxItems: 5, help: "One line shows as a short note. Two or more show as a list with ticks." }),
          },
          [
            // "Plan your path to medicine" first (owner's call, Nov 2026).
            { title: "Plan Your Path to Medicine", body: "School lists, MCAT strategy, gap years and reapplying, from people who made the same calls.", photo: PHOTOS.pathPlan, button: "Find a Strategy Mentor", href: "/mentors?service=SCHOOL_LIST&service=MCAT&service=REAPPLICANT", tag: "", points: ["School List", "MCAT Strategy", "Gap Years", "Reapplying"] },
            { title: "Write a Standout Application", body: "Personal statement, activities and secondaries, shaped by someone who just wrote theirs.", photo: PHOTOS.pathApplication, button: "Find an Application Mentor", href: "/mentors?service=PERSONAL_STATEMENT&service=SECONDARIES&service=ACTIVITIES", tag: "Essays", points: ["Line edits and written feedback from someone who wrote winning ones."] },
            { title: "Prepare for MMI and Traditional Interviews", body: "Mock interviews with written feedback after every session.", photo: PHOTOS.pathInterviews, button: "Find an Interview Mentor", href: "/mentors?service=MMI&service=TRADITIONAL_INTERVIEW", tag: "Interviews", points: ["MMI and traditional mock interviews over video."] },
          ],
          { maxItems: 6 },
        ),
      }),
      ...section("“Every mentor, vetted”", {
        vetEyebrow: text("Small label", "How We Vet Mentors", { max: 40 }),
        vetTitle: text("Heading", "Every Mentor, Interviewed by Our Senior Team", { max: 80 }),
        vetText: long("Text", "Anyone can call themselves an admissions coach. On MentorsMD, nobody mentors until they've interviewed with each member of our senior team, so every mentor has real experience and outstanding results.", { max: 800 }),
        vetLink: text("Link to the senior team", "Meet Our Senior Team →", { max: 60 }),
        vetPhoto: image("Background photo", PHOTOS.vetting, "Not shown in the current design (the panel is plain dark purple)."),
        vetItems: list(
          "Points beside the text",
          "Point",
          { title: text("Title", "", { max: 60, required: true }), body: long("Text", "", { max: 300 }) },
          [
            { title: "Interviewed", body: "A rigorous interview with each of our senior team members." },
            { title: "Real Experience", body: "Real, hands-on experience with every service they offer." },
            { title: "Outstanding Results", body: "Only mentors with outstanding results of their own are accepted." },
            // Mentors are invite-only, so there's no acceptance rate to show.
            { title: "By Application Only", body: "Mentors apply, interview with each of our senior team members, and join only if we invite them." },
          ],
          { maxItems: 8, help: "Numbered in order. Shown on the How it works page (and on the homepage if you turn that section on)." },
        ),
      }),
      ...section("Featured mentors", {
        featuredEyebrow: text("Small label", "Featured Mentors", { max: 40 }),
        featuredTitle: text("Heading", "Meet a Few of Our Mentors", { max: 80 }),
        featuredLink: text("Link", "Browse All Mentors →", { max: 60 }),
      }),
      ...section("“Everything you need to get in”", {
        featuresEyebrow: text("Small label", "How It Works", { max: 40 }),
        featuresTitle: text("Heading", "Everything You Need to Get In", { max: 80 }),
        featuresUnderline: text("Underlined words in the heading", "Get In", { max: 60, help: "Leave blank for none." }),
        features: list(
          "Items",
          "Item",
          {
            title: text("Title", "", { max: 80, required: true }),
            body: long("Text", "", { max: 500 }),
            cta: text("Link label", "Browse mentors", { max: 40 }),
            href: link("Button opens", "/mentors", { required: true }),
            photo: image("Picture on the right (optional)", "", "Shown beside the rows while this one is open, instead of the phone pictures."),
            tag: text("Small label (not shown in the current design)", "", { max: 30 }),
            screen: text("Short line (not shown in the current design)", "", { max: 120 }),
          },
          [
            { title: "Work 1-on-1 with a Vetted Mentor", body: "Message any mentor for free, then book help with one specific task, on your timeline.", cta: "Browse Mentors", href: "/mentors", photo: "", tag: "MESSAGING", screen: "Message a mentor, ask questions, and book once they reply." },
            { title: "Get Your Essays Reviewed", body: "Personal statements, activities and secondaries, with line edits and written feedback from someone who wrote winning ones.", cta: "Find an Essay Mentor", href: "/mentors?service=PERSONAL_STATEMENT&service=SECONDARIES&service=ACTIVITIES", photo: "", tag: "ESSAY REVIEW", screen: "Line edits and written feedback, logged against your hours." },
            { title: "Practice Your Interviews", body: "MMI and traditional mock interviews over video, with written feedback after every session. Book the call on your mentor's calendar once you've paid.", cta: "Book a Mock Interview", href: "/mentors?service=MMI&service=TRADITIONAL_INTERVIEW", photo: "", tag: "MOCK MMI", screen: "Pick a time on your mentor's calendar and join from your order." },
            { title: "Pay for Hours, See Every One", body: "You pay MentorsMD for hours, not the mentor. Every call and block of written work is logged on your package page, so you always know how many hours are left.", cta: "Get Started", href: "/signup", photo: "", tag: "SECURE PAYMENT", screen: "Hours bought → Hours logged → Marked complete → Approved" },
            { title: "Ask for One Last Revision", body: "When your mentor marks the work complete, you have 48 hours to approve it, or ask for one last call or one last revision.", cta: "See How It Works", href: "/how-it-works", photo: "", tag: "REVISIONS", screen: "Marked complete → 48 hours to approve or ask for one more" },
            { title: "Help if Something Goes Wrong", body: "Open a dispute from your order and a MentorsMD admin steps in. They look at what happened and decide whether to refund it as MentorsMD credit you can use with any mentor.", cta: "Read Our Safety Tips", href: "/safety", photo: "", tag: "DISPUTES", screen: "Dispute opened → MentorsMD admin reviews → Credit if needed" },
          ],
          { maxItems: 10, help: "Rows that open one after another, with a slideshow of the phone app on the right (or the open row's own picture)." },
        ),
        featuresButton: text("Button under the rows", "Get Started", { max: 40 }),
        featuresMoreLink: text("Link under the rows (to How it works)", "How We Vet Mentors, and Your Questions Answered →", { max: 80, help: "Opens the How it works page, which has the vetting panel and the questions. Leave blank for none." }),
      }),
      ...section("Testimonials", {
        testimonialsEyebrow: text("Small label", "Testimonials", { max: 40 }),
        testimonialsTitle: text("Heading", "Don't Just Take Our Word for It", { max: 80 }),
        testimonials: list(
          "Hand-picked testimonials",
          "Testimonial",
          {
            name: text("Name", "", { max: 60, required: true }),
            detail: text("Detail (e.g. Accepted to …)", "", { max: 100 }),
            quote: long("Quote", "", { max: 800, required: true }),
            rating: text("Stars (1–5)", "5", { max: 1 }),
          },
          TESTIMONIALS.map((t) => ({ name: t.name, detail: t.detail, quote: t.quote, rating: String(t.rating ?? 5) })),
          { help: "Only with permission. Real reviews from completed orders are added automatically. The homepage section shows once there are at least 3 in total. They also show on the Reviews page (always linked in the top bar and footer)." },
        ),
      }),
      ...section("Frequently asked questions", {
        faqTitle: text("Heading", "Questions, Answered", { max: 80 }),
        faq: list(
          "Questions",
          "Question",
          { question: text("Question", "", { max: 200, required: true }), answer: long("Answer", "", { max: 1500, required: true }) },
          [],
          { help: "The section is hidden while there are no questions. The same questions also show on the How it works page." },
        ),
      }),
      ...section("Final call to action", {
        ctaEyebrow: text("Small label (optional)", "", { max: 40 }),
        ctaTitle: text("Heading", "Ready When You Are", { max: 80 }),
        ctaText: long("Text", "Message any vetted mentor or book a free 15-minute intro call. You only pay for the hours you buy, and every hour is logged.", { max: 400 }),
        ctaButton: text("Button label", "Find a Mentor", { max: 40 }),
      }),
    },
  },

  seniorTeam: {
    label: "Senior team",
    path: "/senior-team",
    fields: {
      ...section("Intro", {
        eyebrow: text("Small label", "Who Vets Our Mentors", { max: 40 }),
        title: text("Heading", "Our Senior Team", { max: 80 }),
        intro: long("Intro", "Every MentorsMD mentor goes through a rigorous interview with each of us before they're invited, so students know anyone they message has real experience and outstanding results.", { max: 800 }),
      }),
      ...section("People", {
        people: list(
          "People",
          "Person",
          {
            name: text("Name", "", { max: 80, required: true }),
            title: text("Title", "", { max: 100 }),
            school: text("School (optional)", "", { max: 160, help: "Shown under the title, with the school's logo when it has one." }),
            creds: text("Credentials (optional)", "", { max: 200, help: "Shown on the homepage's senior team cards." }),
            photo: image("Photo", ""),
            bio: long("Bio", "", { max: 6000, help: "Each line break starts a new paragraph." }),
            focus: lines("Focus tags (not shown in the current design)", [], { max: 60, maxItems: 10, help: "One per line." }),
          },
          SENIOR_TEAM.map((p) => ({
            name: p.name,
            title: p.title,
            school: p.school || "",
            creds: p.creds || "",
            photo: positionToFocus(p.photo, p.photoPosition),
            bio: p.bio.join("\n\n"),
            focus: p.focus,
          })),
          { maxItems: 12 },
        ),
      }),
      ...section("Bottom box", {
        ctaTitle: text("Heading", "Want to Mentor with Us?", { max: 80 }),
        ctaText: long("Text", "Med students, residents, BS/MD undergrads, gap-year students and others on the path to medicine can apply. If it looks like a fit, you'll interview with each of us.", { max: 400 }),
        ctaButton: text("Button label", "Apply to Mentor", { max: 40 }),
      }),
    },
  },

  becomeMentor: {
    label: "Become a mentor",
    path: "/become-a-mentor",
    fields: {
      ...section("Intro", {
        eyebrow: text("Small label", "For Med Students, Residents, Gap Years & BS/MD Undergrads", { max: 60 }),
        title: text("Heading", "Mentor the Next Class of Doctors", { max: 100 }),
        intro: long("Intro", "Mentoring on MentorsMD is by application only. Every applicant goes through a rigorous interview with each of our senior team members before they receive an invite, so students know anyone they message has real experience and outstanding results.", { max: 800 }),
        image: image("Picture under the intro", PHOTOS.becomeMentor, "Shown centered in the painted lavender panel. Remove it to hide the panel."),
        imageAlt: text("What the picture shows (read aloud by screen readers)", "Students in white coats clapping at a white coat ceremony", { max: 160 }),
        applyButton: text("Button label", "Apply to Mentor", { max: 40 }),
      }),
      ...section("Perks", {
        perks: list(
          "Perks",
          "Perk",
          { title: text("Title", "", { max: 60, required: true }), body: long("Text", "", { max: 400 }) },
          [
            { title: "Set Your Own Rate", body: "Choose your hourly rate, hour bundles and specialized packages. Take on only as many students as you want, and pause any time." },
            { title: "Get Paid Reliably", body: "You keep 70% of every sale. Students pay MentorsMD up front, so you never chase an invoice. You're paid every month, on the 24th, for the hours you've worked, and for unused hours once a package is approved." },
            { title: "Calls on Your Calendar", body: "Set your weekly hours once. Students book calls in your open times, only after they've paid, and calls happen in a private MentorsMD video room." },
          ],
          { maxItems: 6 },
        ),
      }),
      ...section("How to join", {
        howTitle: text("Heading", "How to Join", { max: 60 }),
        steps: lines(
          "Steps",
          [
            "Fill in the short application: your medical school (or college, for BS/MD undergrads), residency if you have one, your resume and a few lines about yourself.",
            "If your application looks like a fit, you interview with each of our senior team members.",
            "After the interviews, if you're a fit, we email you a one-time invite link to set up your profile.",
          ],
          { max: 400, maxItems: 8, help: "One step per line. They're numbered automatically." },
        ),
        inviteNote: text("Note next to the button", "Already have an invite? Open the link in your invite email.", { max: 200 }),
      }),
      ...section("Application form", {
        applyTitle: text("Heading", "Apply to Mentor", { max: 60 }),
        applyText: long("Text", "Tell us a little about yourself. Our senior team reviews every application and usually replies within a few days.", { max: 400 }),
      }),
    },
  },

  howItWorks: {
    label: "How it works",
    path: "/how-it-works",
    fields: {
      ...section("Intro", {
        eyebrow: text("Small label", "How It Works", { max: 40 }),
        title: text("Heading", "How MentorsMD Works", { max: 80, required: true }),
        intro: long("Intro", "MentorsMD connects you with med students, residents, gap-year students and more who've been through admissions recently. Every mentor is vetted by our senior team, prices are set by the hour, and every hour you use is logged where you can see it.", { max: 600 }),
        image: image("Picture under the intro", PHOTOS.howItWorks, "Shown centered in the painted lavender panel. Remove it to hide the panel."),
        imageAlt: text("What the picture shows (read aloud by screen readers)", "Students in white coats talking together outside", { max: 160 }),
      }),
      ...section("Steps", {
        stepsEyebrow: text("Small label", "The Process", { max: 40 }),
        stepsTitle: text("Heading", "Four Simple Steps", { max: 80 }),
        steps: list(
          "Steps",
          "Step",
          { title: text("Title", "", { max: 80, required: true }), body: long("Text", "", { max: 400 }) },
          [
            { title: "Find a Mentor", body: "Browse vetted mentors by what you need help with: personal statement, secondaries, interviews, MCAT and more." },
            { title: "Message or Book a Free Intro Call", body: "Ask questions or book a free 15-minute intro call. Buying unlocks once the mentor replies or your intro call happens." },
            { title: "Book and Pay Securely", body: "You pay MentorsMD for hours at your mentor's rate, not the mentor directly. Every call and block of written work is logged on your package page." },
            { title: "Get Your Feedback or Have Your Call", body: "Book 30- or 60-minute calls on your mentor's calendar and join a private MentorsMD video room, or send work for written feedback. Every hour is logged on your package page." },
          ],
          { maxItems: 6, help: "Shown as numbered columns. The vetting panel and the questions below them are edited on the Homepage." },
        ),
      }),
      ...section("Payment protection & safety", {
        protectEyebrow: text("Small label", "Payment & Safety", { max: 40 }),
        protectTitle: text("Heading", "Your Payment and Safety, Protected", { max: 80 }),
        protectText: long("Text", "We built MentorsMD so students never have to take a mentor's word for it.", { max: 400 }),
        protectItems: list(
          "Points",
          "Point",
          { title: text("Title", "", { max: 80, required: true }), body: long("Text", "", { max: 400 }) },
          [
            { title: "Secure Payments Through MentorsMD", body: "You pay MentorsMD, not the mentor, and every hour used is logged where you can see it. Packages are priced on an estimate of the hours; if you finish early, the unused hours aren't refunded, so mentors aren't penalized for working efficiently." },
            { title: "48 Hours to Approve, Revise or Dispute", body: "When your mentor marks the work complete, you have 48 hours to approve it, ask for one last call or revision, or open a dispute. A MentorsMD admin reviews every dispute and decides whether to refund it as MentorsMD credit, which never expires and works with any mentor." },
            { title: "Private Video Calls", body: "Calls happen in a private MentorsMD video room that you join from your order, so there's no need to share your phone number or personal accounts." },
            { title: "Parental Consent Under 18", body: "Students aged 13 to 17 need a parent or guardian's consent before they can message or book. Parents get a receipt for every order." },
          ],
          { maxItems: 6, help: "Icons follow the order: lock, arrows, video camera, shield, clock. Four points fill the grid evenly. Links to Safety tips and Community Guidelines are added below automatically." },
        ),
      }),
      ...section("Final call to action", {
        ctaEyebrow: text("Small label (optional)", "", { max: 40 }),
        ctaTitle: text("Heading", "Ready to Get Started?", { max: 80 }),
        ctaText: long("Text", "Message any vetted mentor for free. When you book, you pay for hours at your mentor's rate and every hour used is logged on your package page.", { max: 400 }),
      }),
    },
  },

  reviews: {
    label: "Reviews",
    path: "/reviews",
    fields: {
      ...section("Intro", {
        eyebrow: text("Small label", "Reviews", { max: 40 }),
        title: text("Heading", "What Students Say", { max: 80, required: true }),
        intro: long("Intro", "What students say after working one-on-one with a MentorsMD mentor. Every review comes from a completed package.", { max: 400, help: "The reviews themselves come from completed orders, plus the hand-picked testimonials in Homepage → Testimonials." }),
      }),
      ...section("When there are no reviews yet", {
        emptyTitle: text("Heading", "Reviews Are on Their Way", { max: 80 }),
        emptyText: long("Text", "Our first students are working with their mentors now. In the meantime, every mentor is vetted by our senior team, and every hour you use is logged where you can see it.", { max: 400 }),
      }),
    },
  },

  mentors: {
    label: "Mentors (browse)",
    path: "/mentors",
    fields: {
      ...section("Intro", {
        eyebrow: text("Small label", "Vetted Mentors", { max: 40 }),
        title: text("Heading", "Find Your Mentor", { max: 60 }),
        intro: text("Intro line", "Every mentor is vetted by our senior team. Message anyone for free.", { max: 200 }),
      }),
      ...section("When there are no mentors yet", {
        emptyTitle: text("Heading", "Mentors Are Joining Soon", { max: 80 }),
        emptyText: long("Text", "Every mentor goes through a rigorous interview with our senior team, so we add them carefully. Check back soon.", { max: 400 }),
        emptyLink: text("Link to Become a mentor", "Are you a med student, resident, gap-year student or BS/MD undergrad? Apply to Mentor", { max: 100 }),
      }),
      ...section("“Tell me when mentors join” box (shown with the no-mentors message)", {
        waitlistTitle: text("Heading", "Get an Email When Mentors Join", { max: 80 }),
        waitlistText: long("Text", "Leave your email and we'll let you know as soon as you can book a mentor. No spam, one email.", { max: 300 }),
        waitlistButton: text("Button", "Tell Me When Mentors Join", { max: 40, required: true }),
        waitlistSuccess: long("Thank-you message", "You're on the list. We'll email you as soon as mentors are available.", { max: 300, required: true }),
      }),
    },
  },

  contact: {
    label: "Contact",
    path: "/contact",
    fields: {
      ...section("Contact details", {
        email: text("Email", process.env.NEXT_PUBLIC_CONTACT_EMAIL || "hello@mentorsmd.com", { max: 120, required: true }),
        phone: text("Phone (optional)", process.env.NEXT_PUBLIC_CONTACT_PHONE || "", { max: 40, help: "The phone card only shows when a number is set." }),
      }),
      ...section("Contact us", {
        eyebrow: text("Small label", "Contact", { max: 40 }),
        title: text("Heading", "Contact Us", { max: 60 }),
        intro: long("Intro", "Have a question, ran into an issue, or want to talk to a real person? We usually reply within one business day.", { max: 400 }),
        orderTitle: text("Other questions box: order help heading", "Problem with an Order?", { max: 80 }),
        orderText: long("Other questions box: order help text", "Open the order and use “Report a Problem” (or “Open a Dispute” once your mentor marks it complete). Payment stays on hold while our team looks into it.", { max: 400 }),
        mentorBoxTitle: text("Other questions box: mentor applications heading", "Want to Become a Mentor?", { max: 80 }),
        mentorBoxBefore: text("Other questions box: mentor text before the link", "Please don't email your resume.", { max: 200 }),
        mentorBoxLink: text("Other questions box: mentor link", "Apply with the mentor application form", { max: 100 }),
        mentorBoxAfter: text("Other questions box: mentor text after the link", "so our senior team can review it.", { max: 200 }),
      }),
      ...section("Message form", {
        formTitle: text("Heading", "Send Us a Message", { max: 80 }),
        formIntro: long("Text above the form", "Or write to us here and we'll reply by email.", { max: 300 }),
        formSuccess: long("Thank-you message", "Thanks, your message is on its way. We've emailed you a copy and usually reply within one business day.", { max: 300, required: true }),
      }),
      ...section("Contact page for future mentors (/contact?topic=mentor)", {
        mentorTitle: text("Heading", "Apply to Mentor", { max: 60 }),
        mentorIntro: long("Intro", "Mentor applications go through our short application form: your medical school (or college, for BS/MD undergrads), resume and a few lines about yourself. Our senior team reviews every one and replies within a few days.", { max: 400 }),
      }),
    },
  },

  press: {
    label: "Press",
    path: "/press",
    about: "The page at /press. Hidden from visitors (they get “page not found”) until “Press page” is switched on in Site settings; admins can always open it.",
    fields: {
      ...section("Intro", {
        title: text("Heading", "MentorsMD in the News", { max: 80, required: true }),
        intro: long("Intro", "Articles, interviews and podcasts featuring MentorsMD and our mentors.", { max: 600 }),
      }),
      ...section("Press mentions", {
        items: list(
          "Press mentions",
          "Mention",
          {
            outlet: text("Outlet (newspaper, podcast, site…)", "", { max: 80, required: true }),
            logo: image("Outlet logo", "", "Optional. A wide logo on a see-through or white background looks best."),
            headline: text("Headline", "", { max: 200, required: true }),
            date: text("Date", "", { max: 40, help: "Shown as typed, e.g. Oct 2026." }),
            href: link("Link to the article", "", { help: "Opens in a new tab." }),
            quote: long("Quote (optional)", "", { max: 600, help: "A short line from the piece." }),
          },
          [],
          { maxItems: 30, help: "Shown newest first in the order listed here." },
        ),
        emptyText: text("Text while there are no mentions", "Press mentions are coming soon.", { max: 200 }),
      }),
      ...section("Press questions box", {
        contactTitle: text("Heading", "Press Questions", { max: 80 }),
        contactText: long("Text", "For interviews and press questions, email us.", { max: 400, help: "The email address under it is the one set on the Contact page." }),
      }),
    },
  },

  footer: {
    label: "Footer",
    path: "/",
    about: "The bottom of every page.",
    fields: {
      ...section("Footer", {
        tagline: text("Tagline under the logo", "Vetted mentors for the road to medical school.", { max: 120 }),
      }),
      ...section("Social links", {
        trustpilot: link("Trustpilot", "", { help: "Full address, e.g. https://www.trustpilot.com/review/mentorsmd.com. Until it is filled in, the icon shows greyed out as \"coming soon\"." }),
        reddit: link("Reddit", ""),
        linkedin: link("LinkedIn", ""),
        instagram: link("Instagram", ""),
        tiktok: link("TikTok (not shown in the current footer)", ""),
        x: link("X (Twitter)", ""),
        youtube: link("YouTube", ""),
      }),
    },
  },
  // Things shown on more than one page.
  siteSettings: {
    label: "Site settings",
    path: "/",
    about: "Things used on several pages: the scrolling school logo strips, the school logos on mentor profiles and whether the Press page is shown.",
    fields: {
      ...section("Mentor schools strip", {
        mentorSchoolsTitle: text("Heading", "Our Mentors Come From", { max: 80 }),
        mentorSchools: schoolList(
          "Schools",
          "The scrolling strip of school logos on the Homepage and Become a mentor pages (move or hide it on each page's Layout tab). It's hidden while the list is empty. Use only schools your current mentors actually attend.",
        ),
      }),
      ...section("“Where our students have been accepted” wall", {
        acceptedTitle: text("Heading", "Where Our Students Have Been Accepted", { max: 80 }),
        acceptedSchools: schoolList(
          "Schools",
          "The wall of logos: the Homepage shows the first 12, the Reviews page shows them all (move or hide it on each page's Layout tab). It's hidden while the list is empty. Use only schools MentorsMD students actually got into.",
          // The owner's list (Dec 2 2026), logos in public/images/accepted. The
          // homepage shows the first 12; Reviews shows them all.
          [
            { name: "Harvard University", logo: "/images/accepted/harvard.png", href: "" },
            { name: "Stanford University", logo: "/images/accepted/stanford.png", href: "" },
            { name: "Johns Hopkins University", logo: "/images/accepted/hopkins.png", href: "" },
            { name: "University of Pennsylvania (Perelman)", logo: "/images/accepted/penn.png", href: "" },
            { name: "Columbia University", logo: "/images/accepted/columbia.png", href: "" },
            { name: "Yale University", logo: "/images/accepted/yale.png", href: "" },
            { name: "Duke University", logo: "/images/accepted/duke.png", href: "" },
            { name: "UC San Francisco", logo: "/images/accepted/ucsf.png", href: "" },
            { name: "New York University", logo: "/images/accepted/nyu.png", href: "" },
            { name: "Washington University in St. Louis", logo: "/images/accepted/wustl.png", href: "" },
            { name: "Cornell University", logo: "/images/accepted/cornell.png", href: "" },
            { name: "Northwestern University", logo: "/images/accepted/northwestern.png", href: "" },
            { name: "Brown University (BS/MD)", logo: "/images/accepted/brown.png", href: "" },
            { name: "Case Western Reserve University (BS/MD)", logo: "/images/accepted/case.png", href: "" },
            { name: "Penn State / Thomas Jefferson University (BS/MD)", logo: "/images/accepted/pennstate.png", href: "" },
            { name: "University of Pittsburgh (BS/MD)", logo: "/images/accepted/pitt.png", href: "" },
            { name: "University of Rochester (BS/MD)", logo: "/images/accepted/rochester-shield.png", href: "" },
          ],
        ),
      }),
      ...section("School logos for mentor profiles", {
        schoolLogos: list(
          "Logos",
          "School",
          {
            name: text("School name", "", { max: 120, required: true, help: "Spelled exactly as on mentor profiles (the medical school list), e.g. “Duke University School of Medicine”." }),
            logo: image("Logo", "", "A square logo on a see-through or white background looks best."),
          },
          [],
          {
            maxItems: 200,
            help: "Logos shown next to a mentor's school and in “Successful clients at” on cards and profiles. Every school in the medical school list already has a built-in logo, so add one here only to replace it or for a school that isn't on the list (it shows its initials). Logos in the strips above are used too, so you don't need to add those twice.",
          },
        ),
      }),
      ...section("Senior team “trained at” strip", {
        trainedAtTitle: text("Heading", "Our Senior Team Studied and Trained At", { max: 80 }),
        trainedAt: schoolList("Schools", "The scrolling strip on the Senior team page (move or hide it on that page's Layout tab). It's hidden while the list is empty."),
      }),
      ...section("Press page", {
        showPress: choice(
          "Press page",
          "off",
          [
            { value: "off", label: "Hidden: visitors get “page not found”, only admins can open it" },
            { value: "on", label: "Shown: anyone can open /press, with a Press link in the footer" },
          ],
          "Edit the page itself in Website → Press.",
        ),
      }),
    },
  },
  // The "How to Set Up Your Offers" pop-up in the mentor area
  // (components/OfferGuide.tsx). Not a public page: mentors see it, and
  // /dashboard/offer-guide shows it to admins for the preview.
  mentorGuide: {
    label: "Offer guide",
    path: "/dashboard/offer-guide",
    about: "The pop-up mentors open from Rates & packages, Home and My profile: example packages, hourly work and freelancing notes.",
    fields: {
      ...section("Top of the pop-up", {
        title: text("Heading", GUIDE_DEFAULTS.title, { max: 80, required: true }),
        intro: long("Intro", GUIDE_DEFAULTS.intro, { max: 400 }),
      }),
      ...section("Package Examples tab", {
        packagesIntro: long("Intro", GUIDE_DEFAULTS.packagesIntro, { max: 600 }),
        packageExamples: list(
          "Example packages",
          "Example",
          {
            title: text("Title", "", { max: 120, required: true }),
            hours: text("Estimated hours", "", { max: 5, help: "A number from 1 to 40, in half-hour steps. The price line is worked out from this, and is hidden if it doesn't fit." }),
            format: choice("Format", "WRITTEN_CALL", FORMATS),
            topic: text("Topic", "", { max: 60 }),
            included: long("What's included", "", { max: 1200 }),
            note: text("Tip", "", { max: 240 }),
          },
          GUIDE_DEFAULTS.packageExamples,
          { maxItems: 10 },
        ),
        packageRules: lines("How packages work", GUIDE_DEFAULTS.packageRules, { max: 300, maxItems: 10, help: "One point per line. These describe the site's rules, so change them only if the rule changed." }),
      }),
      ...section("Hourly & Bundles tab", {
        hourlyIntro: long("Intro", GUIDE_DEFAULTS.hourlyIntro, { max: 600 }),
        hourlyOptions: list(
          "The three kinds of offer",
          "Offer",
          {
            name: text("Name", "", { max: 60, required: true }),
            what: long("What it is", "", { max: 500 }),
            fits: lines("When it fits", [], { max: 240, maxItems: 6, help: "One point per line." }),
          },
          GUIDE_DEFAULTS.hourlyOptions,
          { maxItems: 6 },
        ),
        hourlyNotes: lines("Good to know", GUIDE_DEFAULTS.hourlyNotes, { max: 300, maxItems: 10, help: "One point per line." }),
      }),
      ...section("Freelancing Notes tab", {
        notesIntro: long("Intro", GUIDE_DEFAULTS.notesIntro, { max: 600 }),
        noteGroups: list(
          "Groups of notes",
          "Group",
          {
            title: text("Heading", "", { max: 80, required: true }),
            points: lines("Points", [], { max: 500, maxItems: 10, help: "One point per line." }),
          },
          GUIDE_DEFAULTS.noteGroups,
          { maxItems: 12 },
        ),
      }),
    },
  },
  // The Mentor Handbook (/dashboard/handbook): freelancing tips, pricing
  // and taxes. Not a public page: only logged-in mentors (and admins) see it.
  mentorHandbook: {
    label: "Mentor handbook",
    path: "/dashboard/handbook",
    about: "A page in the mentor area only logged-in mentors can open: pricing without haggling, payouts, taxes and working tips.",
    fields: {
      ...section("Top of the page", {
        title: text("Heading", HANDBOOK_DEFAULTS.title, { max: 80, required: true }),
        intro: long("Intro", HANDBOOK_DEFAULTS.intro, { max: 600 }),
      }),
      ...section("Sections", {
        sections: list(
          "Sections",
          "Section",
          {
            title: text("Heading", "", { max: 100, required: true }),
            intro: long("Intro (optional)", "", { max: 800 }),
            points: lines("Points", [], { max: 700, maxItems: 15, help: "One point per line. Start a point with **bold words** to show them in bold." }),
          },
          HANDBOOK_DEFAULTS.sections,
          { maxItems: 12, help: "Each section gets a link at the top of the page. The pay and tax points describe the site's rules (70%, the 24th, 48 hours), so change them only if a rule changed." },
        ),
      }),
      ...section("Box at the bottom", {
        helpTitle: text("Heading", HANDBOOK_DEFAULTS.helpTitle, { max: 80 }),
        helpText: long("Text", HANDBOOK_DEFAULTS.helpText, { max: 600, help: "Links to Contact, the Community Guidelines, the Mentor Agreement and the Offer Guide show under this text." }),
      }),
    },
  },
} satisfies Record<string, { label: string; path: string; about?: string; fields: Record<string, FieldDef> }>;

export type SitePageKey = keyof typeof SITE_PAGES;
export type PageFields<K extends SitePageKey> = (typeof SITE_PAGES)[K]["fields"];
export type PageValues<K extends SitePageKey> = { [F in keyof PageFields<K>]: ValueOf<PageFields<K>[F]> } & { layout: LayoutItem[] };
export type StoredValues = Record<string, unknown>;

export const SITE_PAGE_KEYS = Object.keys(SITE_PAGES) as SitePageKey[];
export const isSitePageKey = (k: unknown): k is SitePageKey => typeof k === "string" && Object.prototype.hasOwnProperty.call(SITE_PAGES, k);
export const pageFields = (key: SitePageKey) => SITE_PAGES[key].fields as Record<string, FieldDef>;
// A line about where the page shows, for pages that aren't one address (Footer, Site settings, Press).
export const pageAbout = (key: SitePageKey): string | null => (SITE_PAGES[key] as { about?: string }).about ?? null;

export function defaultValues<K extends SitePageKey>(key: K): PageValues<K> {
  const out: Record<string, unknown> = {};
  for (const [name, f] of Object.entries(pageFields(key))) out[name] = structuredClone(f.default);
  out.layout = defaultLayout(key);
  return out as PageValues<K>;
}

// ---- checking values --------------------------------------------------------

// Links: a page on this site, or a full http(s)/mailto address. Never
// javascript: or anything else a browser would run.
export function isSafeHref(h: string) {
  return (h.startsWith("/") && !h.startsWith("//") && !h.startsWith("/\\")) || /^https?:\/\/[^\s]+$/i.test(h) || /^mailto:[^\s]+$/i.test(h);
}
export const safeHref = (h: string, fallback = "/") => (isSafeHref(h) ? h : fallback);

// Photos: one of the site's own images, an upload in Supabase Storage
// (public-media bucket, "site/" folder), or an older upload in Vercel Blob.
export function isSafeImage(u: string) {
  const base = stripFocus(u);
  if (!base) return true;
  if (/^\/images\/[A-Za-z0-9._\-/]+$/.test(base) && !base.includes("..")) return true;
  try {
    const url = new URL(base);
    if (url.protocol !== "https:") return false;
    if (url.hostname.endsWith(".public.blob.vercel-storage.com")) return true;
    let supabase = "";
    try {
      supabase = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL || "").origin;
    } catch {}
    return (
      !!supabase &&
      `${url.origin}` === supabase &&
      /^\/storage\/v1\/object\/public\/public-media\/(live|preview)\/site\/[A-Za-z0-9._\-/%]+$/.test(url.pathname) &&
      !url.pathname.includes("..") &&
      !url.search
    );
  } catch {
    return false;
  }
}

const clean = (s: string) => s.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");

function checkScalar(f: ScalarDef, raw: unknown, where: string, errors: string[]): string | string[] {
  if (f.type === "lines") {
    const arr = Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split("\n") : [];
    const items = arr.map((x) => clean(String(x ?? "")).replace(/\n/g, " ").trim()).filter(Boolean);
    if (items.length > f.maxItems) errors.push(`${where}: at most ${f.maxItems} lines.`);
    items.forEach((x, i) => {
      if (x.length > f.max) errors.push(`${where}, line ${i + 1}: at most ${f.max} characters.`);
    });
    return items.slice(0, f.maxItems).map((x) => x.slice(0, f.max));
  }
  if (f.type === "choice") {
    const v = typeof raw === "string" ? raw : "";
    if (v && !f.options.some((o) => o.value === v)) errors.push(`${where}: pick one of the options.`);
    return f.options.some((o) => o.value === v) ? v : f.default;
  }
  let v = typeof raw === "string" ? clean(raw) : "";
  v = f.type === "longtext" ? v.trim() : v.replace(/\n/g, " ").trim();
  if (v.length > f.max) errors.push(`${where}: at most ${f.max} characters (now ${v.length}).`);
  if ((f.type === "text" || f.type === "longtext" || f.type === "link") && f.required && !v) errors.push(`${where} can't be empty.`);
  if (f.type === "link" && v && !isSafeHref(v)) errors.push(`${where}: use a page on this site (starting with /) or a full address starting with https://.`);
  if (f.type === "image" && v) {
    if (!isSafeImage(v)) errors.push(`${where}: upload the photo here instead of pasting an address.`);
    else v = withFocus(v, parseFocus(v));
  }
  return v.slice(0, f.max);
}

// Checks one set of fields (a page's, or an added section's).
function checkFields(fields: Record<string, FieldDef>, src: Record<string, unknown>, prefix: string, errors: string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [name, f] of Object.entries(fields)) {
    const raw = name in src ? src[name] : f.default;
    const label = prefix ? `${prefix} → ${f.label}` : f.label;
    if (f.type === "list") {
      const arr = Array.isArray(raw) ? raw : [];
      if (arr.length > f.maxItems) errors.push(`${label}: at most ${f.maxItems}.`);
      out[name] = arr.slice(0, f.maxItems).map((item, i) => {
        const it = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
        const o: Record<string, unknown> = {};
        for (const [sub, sf] of Object.entries(f.fields as Record<string, ScalarDef>)) {
          o[sub] = checkScalar(sf, it[sub], `${label} → ${f.itemLabel} ${i + 1} → ${sf.label}`, errors);
        }
        return o;
      });
    } else {
      out[name] = checkScalar(f, raw, label, errors);
    }
  }
  return out;
}

// The page's layout: built-in sections in the saved order (unknown ids
// dropped, any missing ones slotted back in after the section before them),
// plus up to MAX_ADDONS added sections with checked fields. With
// dropInvalid, added sections that fail a check are left out (used when
// showing stored content).
export function checkLayout(key: string, raw: unknown, errors: string[], opts: { dropInvalid?: boolean } = {}): LayoutItem[] {
  const builtins = sectionsFor(key);
  if (!builtins.length) return [];
  if (raw === undefined || raw === null) return defaultLayout(key);
  if (!Array.isArray(raw)) {
    errors.push("Page layout: not a list of sections.");
    return defaultLayout(key);
  }
  const out: LayoutItem[] = [];
  const seen = new Set<string>();
  let addons = 0;
  let tooMany = false;
  for (const entry of raw.slice(0, builtins.length + MAX_ADDONS + 20)) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const it = entry as Record<string, unknown>;
    const id = typeof it.id === "string" ? it.id : "";
    if (!id || seen.has(id)) continue;
    const base: LayoutItem = { id };
    if (it.hidden === true) base.hidden = true;
    if (typeof it.space === "string" && (SPACES as string[]).includes(it.space)) base.space = it.space as LayoutItem["space"];
    const builtin = builtins.find((b) => b.id === id);
    if (builtin) {
      if (builtin.keepVisible) delete base.hidden;
      seen.add(id);
      out.push(base);
      continue;
    }
    if (!ADDON_ID.test(id) || !isAddonType(it.type)) continue;
    if (addons >= MAX_ADDONS) {
      tooMany = true;
      continue;
    }
    const def = ADDON_TYPES[it.type];
    const itemErrors: string[] = [];
    const src = it.data && typeof it.data === "object" && !Array.isArray(it.data) ? (it.data as Record<string, unknown>) : {};
    const data = checkFields(def.fields, src, `Added section “${def.label}” (${addons + 1})`, itemErrors);
    if (it.type === "video" && data.url && !videoEmbedUrl(String(data.url))) itemErrors.push(`Added section “${def.label}” (${addons + 1}): use a YouTube or Vimeo link.`);
    errors.push(...itemErrors);
    if (opts.dropInvalid && itemErrors.length) continue;
    seen.add(id);
    addons++;
    out.push({ ...base, type: it.type, data });
  }
  if (tooMany) errors.push(`Page layout: at most ${MAX_ADDONS} added sections.`);
  // A built-in section missing from the saved layout (e.g. one added to the
  // code after the layout was saved) goes right after the section before it
  // in the built-in order, so it lands where the code puts it.
  builtins.forEach((b, i) => {
    if (seen.has(b.id)) return;
    const prev = i > 0 ? out.findIndex((x) => x.id === builtins[i - 1].id) : -1;
    out.splice(prev + 1, 0, defaultItem(b));
    seen.add(b.id);
  });
  return out;
}

// Checks everything the admin form sends. Returns the cleaned values (all
// fields) and readable error messages.
export function checkValues<K extends SitePageKey>(key: K, input: unknown): { values: PageValues<K>; errors: string[] } {
  const src = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const errors: string[] = [];
  const out = checkFields(pageFields(key), src, "", errors);
  out.layout = checkLayout(key, src.layout, errors);
  return { values: out as PageValues<K>, errors };
}

// Only the fields that differ from the defaults get stored, so untouched
// fields keep following the built-in text.
export function diffFromDefaults(key: SitePageKey, values: Record<string, unknown>): StoredValues {
  const out: StoredValues = {};
  for (const [name, f] of Object.entries(pageFields(key))) {
    if (name in values && JSON.stringify(values[name]) !== JSON.stringify(f.default)) out[name] = values[name];
  }
  if (Array.isArray(values.layout) && JSON.stringify(values.layout) !== JSON.stringify(defaultLayout(key))) out.layout = values.layout;
  return out;
}

// Stored overrides + defaults -> the values a page shows. Anything stored
// that no longer fits the field (e.g. after a code change) falls back to
// the default.
export function resolveValues<K extends SitePageKey>(key: K, stored: unknown): PageValues<K> {
  const values = defaultValues(key) as Record<string, unknown>;
  if (!stored || typeof stored !== "object" || Array.isArray(stored)) return values as PageValues<K>;
  const s = stored as Record<string, unknown>;
  for (const [name, f] of Object.entries(pageFields(key))) {
    if (!(name in s)) continue;
    const errors: string[] = [];
    if (f.type === "list") {
      if (!Array.isArray(s[name])) continue;
      const { values: one } = checkValues(key, { ...values, [name]: s[name] });
      values[name] = (one as Record<string, unknown>)[name];
    } else {
      const v = checkScalar(f, s[name], f.label, errors);
      if (!errors.length) values[name] = v;
    }
  }
  if ("layout" in s) values.layout = checkLayout(key, s.layout, [], { dropInvalid: true });
  return values as PageValues<K>;
}

// Plain text -> paragraphs: each line break starts a new one.
export const paragraphs = (s: string) => s.split(/\n+/).map((p) => p.trim()).filter(Boolean);
