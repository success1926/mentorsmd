// "Keep Everything on MentorsMD" (Dec 2026): the rules students and mentors
// tick at sign-up, in the pop-up for people who already had an account
// (components/AccountGate.tsx) and at checkout. Safe to import in the
// browser. The phone app has its own copy, mobile/src/lib/rules.ts;
// tests/onsiteRules.test.ts checks that the two say the same.
//
// Each acceptance is a LegalAcceptance row with this kind and version. To
// ask everyone to accept again after a real change, raise the version.
// The full wording is in lib/legalDefaults.ts.
export const ONSITE_RULES_KIND = "ONSITE_RULES";
export const ONSITE_RULES_LABEL = "Keep Everything on MentorsMD";
export const ONSITE_RULES_VERSION = 1;

export type RulesRole = "BUYER" | "SELLER";

export const RULES_TITLE = "Keep Everything on MentorsMD";

export const RULES_ROWS = [
  { key: "calls", label: "Calls", use: "MentorsMD video calls", not: "Not Zoom, Google Meet, FaceTime or phone" },
  { key: "messages", label: "Messages", use: "MentorsMD messages", not: "Not text, email, WhatsApp or Instagram" },
  { key: "writing", label: "Writing", use: "The MentorsMD Notebook", not: "Not Google Docs or Word" },
  { key: "planning", label: "Planning", use: "Notebook sheets and the calendar", not: "Not Google Sheets or Excel" },
  { key: "payment", label: "Payment", use: "MentorsMD checkout", not: "Not Venmo, Zelle, PayPal or cash" },
] as const;

export const RULES_CONTACT = {
  title: "Never share personal contact info.",
  text: "No phone numbers, email addresses or social media, and don’t ask for them.",
};

export const RULES_CHANGED = {
  title: "Our Rules Have Changed",
  text: "All calls, messages, writing, planning and payments need to stay on MentorsMD. If they don’t, we can’t verify what happened or settle a dispute.",
};

export const RULES_SHORT_WHY = "If it happens somewhere else, we can’t verify it, so we can’t settle a dispute.";

const TICK_ONSITE = "I’ll keep all calls, messages, writing, planning and payments on MentorsMD.";
const TICK_CONTACT = "I won’t share or ask for personal contact info.";

type Copy = {
  intro: string;
  sideTitle: string;
  side: string[];
  penaltyTitle: string;
  penalty: { title?: string; text: string }[];
  ticks: string[]; // the last tick, with links to the documents, is added on each screen
  banner: string;
  warning: string;
};

const CAN_CHECK = "Our team can check the messages, calls, files and hours on MentorsMD. That’s how we settle a dispute fairly.";

export const RULES_COPY: Record<RulesRole, Copy> = {
  BUYER: {
    intro: "Everything you need is included. Please read this before you start.",
    sideTitle: "If We Can’t See It, We Can’t Help",
    side: [CAN_CHECK, "We can’t verify anything that happens somewhere else, so we can’t step in."],
    penaltyTitle: "Go Outside MentorsMD and You Lose Your Refund",
    penalty: [{ text: "You won’t get a refund or any credit. Trying to move things off MentorsMD counts too." }],
    ticks: [TICK_ONSITE, TICK_CONTACT, "I understand that if I break these rules, **I won’t get a refund or any credit**."],
    banner: "If you move outside, you won’t get a refund or any credit.",
    warning: "Going outside MentorsMD means you won’t get a refund or any credit.",
  },
  SELLER: {
    intro: "These rules decide whether you get paid. Please read them before you join.",
    sideTitle: "If We Can’t See It, We Can’t Protect Your Pay",
    side: [CAN_CHECK, "If a student disputes your work and it happened somewhere else, we can’t verify it."],
    penaltyTitle: "Go Outside MentorsMD and You Lose Your Payment",
    penalty: [
      { title: "Any Time It Happens", text: "You forfeit your payment for that student’s package." },
      { title: "If It Happens More Than Once", text: "You’re removed from MentorsMD." },
    ],
    ticks: [TICK_ONSITE, TICK_CONTACT, "I understand that if I break these rules, **I forfeit my payment**, and if it happens more than once, **I’m removed from MentorsMD**."],
    banner: "If you move outside, you forfeit your payment. More than once, and you’re removed.",
    warning: "Going outside MentorsMD means you forfeit your payment for this package. If it happens more than once, you’re removed.",
  },
};

export const rulesRole = (role: string | null | undefined): RulesRole => (role === "SELLER" ? "SELLER" : "BUYER");

// What the sender of a flagged message reads.
export const offSiteWarning = (role: string | null | undefined) =>
  `It looks like it shares contact info or moves things off MentorsMD. ${RULES_COPY[rulesRole(role)].warning}`;

export const checkoutTick = (mentorFirst: string) =>
  `I’ll keep all work with ${mentorFirst} on MentorsMD. I understand that if I don’t, I won’t get a refund or any credit.`;
export const CHECKOUT_TICK_MISSING = "Tick the box to keep all work on MentorsMD first.";

// "a **bold** word" -> pieces to draw.
export const boldParts = (s: string) => s.split("**").map((text, i) => ({ text, bold: i % 2 === 1 }));
