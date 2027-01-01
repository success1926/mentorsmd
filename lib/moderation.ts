// Word and phrase checks for messages, delivery notes and file names.
// Everything here is deliberately conservative: only clear-cut slurs and
// threats are blocked. Swearing and insults aren't blocked: the sender is
// asked to edit first, and if they send it anyway it goes to Admin -> Flags
// for a person to look at.
//
// To change a list, edit it here. Matching ignores case, common
// look-alike characters (0 for o, @ for a, $ for s...) and stretched
// letters ("hiiiii").

export type FlagKind =
  | "REPORT"
  | "DISPUTE"
  | "LANGUAGE"
  | "OFF_SITE"
  | "GHOSTWRITING"
  | "CREDENTIALS"
  | "LINK"
  | "AI"
  | "PERFORMANCE"
  | "BLOCKED_MESSAGE"
  | "MINOR"
  | "CALL";

export type Severity = 1 | 2 | 3;

export type Finding = { kind: FlagKind; severity: Severity; reason: string; matches: string[] };

export type WarningKind = "OFF_SITE" | "GHOSTWRITING" | "CREDENTIALS" | "LANGUAGE";

export type TextCheck = {
  // Set when the text must not be sent at all.
  blocked: { reason: string; message: string; matches: string[] } | null;
  // Things to flag for an admin (the message is still sent).
  findings: Finding[];
  // Things the sender is warned about before sending.
  warnings: WarningKind[];
};

// ---------------- Lists ----------------

// Slurs: always blocked. Kept to unambiguous terms only.
const SLURS = [
  "nigger", "niggers", "nigga", "niggas", "faggot", "faggots", "kike", "kikes", "wetback", "wetbacks",
  "raghead", "ragheads", "towelhead", "towelheads", "sandnigger", "beaner", "beaners", "chinaman",
];

// Threats of violence and self-harm encouragement: always blocked.
const THREATS = [
  "i will kill you", "ill kill you", "i'll kill you", "im going to kill you", "i'm going to kill you", "gonna kill you",
  "i will hurt you", "i'll hurt you", "im going to hurt you", "i'm going to hurt you", "gonna hurt you",
  "kill yourself", "kys", "i hope you die", "i know where you live", "i will rape", "rape you", "i will beat you",
  "i'll beat you up", "gonna beat you up", "going to beat you up",
];

// Borderline: never blocked. Warned about, then flagged (low severity) for a person to judge.
const BORDERLINE_WORDS = [
  "retard", "retarded", "retards", "spaz", "tranny", "trannies", "chink", "gook", "coon", "dyke", "fag", "fags",
  "whore", "slut", "cunt", "twat", "bitch",
];
// Swearing. Not "hell", "damn" or "crap" (too mild), "dick" (a name) or
// "prick" (finger prick).
const SWEARS = [
  "fuck", "fucks", "fucked", "fucker", "fuckers", "fuckin", "fucking", "fuckup", "motherfucker", "motherfuckers", "motherfucking", "wtf", "stfu", "fuk", "fck", "fcking",
  "shit", "shits", "shitty", "shitshow", "bullshit", "horseshit", "dipshit", "ass", "asshole", "assholes", "dumbass", "jackass",
  "bitches", "bitching", "son of a bitch", "bastard", "bastards", "dickhead", "pissed", "piss off", "cocksucker", "wanker",
];
// Written with the middle hidden: f**k, sh*t, a**hole, b!tch is handled by the look-alikes.
const HIDDEN_SWEAR_RE = /(?<![a-z0-9*])(f[*#_-]{1,3}c?k(ing|ed|er|in)?|sh[*#]t+y?|s[*#]{2}t|a[*#]{2}(hole)?|b[*#]{1,3}t?ch|bullsh[*#]t)(?![a-z0-9*])/g;
const BORDERLINE_PHRASES = ["fuck you", "fuck off", "screw you", "go to hell", "shut up idiot", "you idiot", "you're stupid", "you are stupid", "you moron"];

// Medical and academic phrases that contain a listed word but are fine.
// They're removed before the borderline check.
const MEDICAL_ALLOW = [
  "growth retardation", "intrauterine growth retardation", "psychomotor retardation", "mental retardation",
  "flame retardant", "cum laude", "magna cum laude", "summa cum laude", "coon's", "spastic paralysis",
];

// Paying outside MentorsMD. Explicit "let's go around the site" = high.
const OFF_SITE_PAY_HIGH = [
  "pay outside", "pay me outside", "pay you outside", "payment outside", "paying outside", "outside of mentorsmd",
  "outside mentorsmd", "off the platform", "off platform", "off the site", "outside the platform", "outside the site",
  "outside the app", "avoid the fee", "avoid fees", "avoid the fees", "skip the fee", "skip the fees", "save on fees",
  "no fees if", "cheaper if you pay", "pay me directly", "pay you directly", "pay directly", "send me the money",
  "send you the money", "pay me privately", "cash instead",
];
const PAYMENT_APPS = [
  "venmo", "venm0", "zelle", "paypal", "pay pal", "cashapp", "cash app", "ca$h app", "apple pay", "google pay", "gpay", "wire transfer",
  "western union", "moneygram", "bitcoin", "usdt", "wise transfer", "revolut",
];
// Moving the conversation somewhere else.
const CONTACT_APPS = [
  "whatsapp", "whats app", "telegram", "wechat", "snapchat", "snap me", "my snap", "instagram", "insta", "dm me on",
  "text me", "call me at", "my number is", "my cell number", "my cell phone", "my cell is", "my phone number", "email me at", "reach me at", "discord", "signal app", "facebook messenger", "my facebook", "my linkedin", "linkedin.com", "facebook.com", "instagram.com", "tiktok.com", "wa.me", "t.me",
  "kik me", "facetime", "imessage", "my email is", "my personal email", "here's my number", "here is my number",
  "what's your number", "what is your number", "what's your phone number", "what is your phone number", "give me your number", "send me your number",
  "add me on", "follow me on", "message me on", "i'll text you", "i will text you", "i can text you", "can i text you",
];
// Zoom on its own is fine: many school interviews are on Zoom.
const MEETING_LINKS = ["zoom.us", "zoom link", "zoom call", "zoom meeting", "meet on zoom", "talk on zoom", "chat on zoom", "call on zoom", "hop on zoom", "jump on zoom", "meet.google.com", "google meet", "teams.microsoft.com", "teams.live.com", "microsoft teams", "skype", "calendly", "whereby.com", "jit.si"];

// Sharing a calendar or a booking page. Just mentioning a calendar is fine:
// MentorsMD calls can be added to a student's own one.
const CALENDARS = [
  "calendar.google.com", "calendar.app.google", "cal.com", "acuityscheduling", "outlook.office", "outlook.live.com", "bookings.cloud.microsoft", "doodle.com",
  "when2meet", "savvycal", "tidycal", "youcanbook.me", "calendar invite", "calendar invites", "calendar invitation", "calendar link", "booking link", "scheduling link",
  "google invite", "outlook invite", "share my calendar", "share your calendar", "shared calendar", "my google calendar", "my outlook calendar", "add me to your calendar",
];

// Doing the work in outside tools. Not plain "word doc": students may
// upload a draft they already have.
const OUTSIDE_TOOLS = [
  "google doc", "google docs", "googledoc", "googledocs", "gdoc", "gdocs", "docs.google.com", "google sheet", "google sheets", "sheets.google.com",
  "google drive", "drive.google.com", "google slides", "onedrive", "sharepoint", "dropbox", "notion.so", "word online", "excel online",
  "office.com", "icloud.com",
];

// Asking for (or offering) work that the student must write themselves.
const GHOSTWRITING = [
  "write my essay", "write my personal statement", "write my ps", "write my secondary", "write my secondaries",
  "write my statement", "write my application", "write my activities", "write my most meaningful", "write it for me",
  "write them for me", "write the essay for me", "write the whole", "write the entire", "write my whole", "write my entire",
  "can you write my", "could you write my", "you write it", "you can write it", "i'll write it for you", "i will write it for you",
  "i can write it for you", "i can write your", "i'll write your", "i will write your", "ghostwrite", "ghost write", "ghostwriting",
  "ghost writing", "do my secondaries", "do my essay", "do my application", "fill out my amcas", "fill out my application",
  "submit it for me", "submit my application for me", "take my casper", "take my mcat",
];
// Asking for login details. Always high severity.
const CREDENTIALS = [
  "amcas password", "aacomas password", "tmdsas password", "amcas login", "aacomas login", "tmdsas login",
  "my password is", "the password is", "send me your password", "send your password", "share your password",
  "give me your password", "send me your login", "share your login", "give me your login", "login info", "login information",
  "login details", "login credentials", "log in details", "log in info", "username and password", "user name and password",
  "portal password",
];

// ---------------- Matching ----------------

const LEET: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", "$": "s", "!": "i" };

// Lowercase, strip invisible characters, undo look-alikes and fancy quotes.
export function normalize(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[​-‏⁠﻿]/g, "")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"');
}

// The same, but only inside words, so "455 hours" isn't read as letters.
const wordsDeLeet = (text: string) => text.replace(/[a-z0-9@$!]+/g, (w) => (/[a-z]/.test(w) ? deLeet(w) : w));

function deLeet(text: string) {
  return text.replace(/[013457@$!]/g, (c) => LEET[c] || c);
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// A word/phrase as a regex: whole words only, letters may be stretched
// ("fuuuck"), spaces may be any run of spaces/punctuation.
function phraseRe(phrase: string) {
  const body = phrase
    .split(" ")
    .map((w) => w.split("").map((c) => (/[a-z]/.test(c) ? `${escapeRe(c)}+` : escapeRe(c))).join(""))
    .join("[\\s._*-]+");
  return new RegExp(`(?<![a-z])${body}(?![a-z])`, "i");
}

const cache = new Map<string, RegExp>();
function re(phrase: string) {
  let r = cache.get(phrase);
  if (!r) {
    r = phraseRe(phrase);
    cache.set(phrase, r);
  }
  return r;
}

function findAll(text: string, list: string[]): string[] {
  const out: string[] = [];
  for (const p of list) {
    const m = text.match(re(p));
    if (m) out.push(m[0]);
  }
  return Array.from(new Set(out));
}

// Contact details typed into a message.
const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}/gi;
// US-style phone numbers, with or without +1 / brackets / separators.
const PHONE_RE = /(?<!\d)(\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}(?!\d)/g;
// An Instagram name: "ig: jane.doe", "my ig".
const IG_RE = /(?<![a-z0-9])(?:my ig|ig\s*:\s*@?[a-z0-9._]{3,}|ig\s+@[a-z0-9._]{3,})(?![a-z0-9])/g;
// Numbers from other countries: +44 7911 123456.
const INTL_PHONE_RE = /(?<![\w+])\+\d[\d\s().-]{7,17}\d(?!\d)/g;
// An email address spelled out: "jane at gmail dot com", "jane (at) gmail".
const SPELLED_EMAIL_RE = /[a-z0-9._-]+\s*(?:(?:\(at\)|\[at\])\s*(?:gmail|yahoo|hotmail|outlook|icloud|aol|protonmail|proton)|\sat\s+(?:gmail|yahoo|hotmail|outlook|icloud|aol|protonmail|proton)\s*(?:\.|\(dot\)|\[dot\]|\sdot\s)\s*(?:com|me|net))(?![a-z])/gi;
// A cash-app style handle like $janedoe.
const CASHTAG_RE = /(?<![\w$])\$[a-z][a-z0-9_]{2,19}\b/gi;

export function contactDetails(text: string): string[] {
  // Typed out: without it, the build sometimes reads these as empty lists and fails.
  const emails: string[] = text.match(EMAIL_RE) || [];
  const phones: string[] = text.match(PHONE_RE) || [];
  const abroad: string[] = text.match(INTL_PHONE_RE) || [];
  const spelled: string[] = text.match(SPELLED_EMAIL_RE) || [];
  const out = [...emails, ...spelled, ...[...phones, ...abroad].filter((p) => p.replace(/\D/g, "").length >= 10)];
  return Array.from(new Set(out.map((s) => s.trim())));
}

// The full check. `context` changes nothing about blocking, but file
// names only get the contact-detail check (a file called
// "essay_jane.doe@example.com.pdf" is how contact info slips through).
export function checkText(raw: string, context: "message" | "delivery" | "filename" = "message"): TextCheck {
  const result: TextCheck = { blocked: null, findings: [], warnings: [] };
  if (!raw || !raw.trim()) return result;
  const text = normalize(raw);

  if (context === "filename") {
    const contact = contactDetails(text.replace(/_/g, " "));
    if (contact.length) {
      result.findings.push({ kind: "OFF_SITE", severity: 1, reason: "Contact details in a file name", matches: contact });
    }
    return result;
  }

  const plain = deLeet(text);

  // 1. Blocked outright.
  const slurs = findAll(plain, SLURS);
  // "Don't kill yourself over one secondary" is kind, not a threat.
  const meant = (t: string) => t.replace(/(don'?t|do not|not|never|without) (have to |need to |going to )?kill(ing)? yourself/g, " ");
  const threats = findAll(meant(text), THREATS).concat(findAll(meant(plain), THREATS));
  if (slurs.length || threats.length) {
    const matches = Array.from(new Set([...slurs, ...threats]));
    result.blocked = {
      reason: threats.length ? "Threat of violence" : "Slur",
      message: threats.length
        ? "This message wasn't sent: it reads as a threat. Please keep messages respectful. See our Community Guidelines."
        : "This message wasn't sent because it contains a slur. Please keep messages respectful. See our Community Guidelines.",
      matches,
    };
    return result;
  }

  // 2. Swearing and insults: warned about, and flagged if sent.
  let allowed = wordsDeLeet(text);
  for (const p of MEDICAL_ALLOW) allowed = allowed.replace(new RegExp(escapeRe(p), "gi"), " ");
  const rude = [...findAll(allowed, BORDERLINE_WORDS), ...findAll(allowed, BORDERLINE_PHRASES), ...findAll(allowed, SWEARS), ...(text.match(HIDDEN_SWEAR_RE) || [])];
  if (rude.length) {
    result.findings.push({ kind: "LANGUAGE", severity: 1, reason: "Swearing or offensive language", matches: Array.from(new Set(rude)) });
    result.warnings.push("LANGUAGE");
  }

  // 3. Paying or talking outside MentorsMD.
  const payHigh = findAll(text, OFF_SITE_PAY_HIGH);
  const payApps = [...findAll(text, PAYMENT_APPS), ...(raw.match(CASHTAG_RE) || [])];
  if (payHigh.length) {
    result.findings.push({ kind: "OFF_SITE", severity: 3, reason: "Asked to pay outside MentorsMD", matches: [...payHigh, ...payApps] });
  } else if (payApps.length) {
    result.findings.push({ kind: "OFF_SITE", severity: 2, reason: "Mentioned a payment app", matches: payApps });
  }
  const contact = [...contactDetails(text), ...findAll(text, CONTACT_APPS), ...(text.match(IG_RE) || [])];
  if (contact.length) {
    result.findings.push({ kind: "OFF_SITE", severity: 1, reason: "Shared contact details or another app", matches: contact });
  }
  const meetings = findAll(text, MEETING_LINKS);
  if (meetings.length) {
    result.findings.push({ kind: "OFF_SITE", severity: 1, reason: "Outside meeting link (calls should use MentorsMD video)", matches: meetings });
  }
  const calendars = findAll(text, CALENDARS);
  if (calendars.length) {
    result.findings.push({ kind: "OFF_SITE", severity: 1, reason: "Shared an outside calendar or booking link (calls are booked on MentorsMD)", matches: calendars });
  }
  const tools = findAll(text, OUTSIDE_TOOLS);
  if (tools.length) {
    result.findings.push({ kind: "OFF_SITE", severity: 1, reason: "Working in an outside tool (writing and planning belong in the Notebook)", matches: tools });
  }
  if (payHigh.length || payApps.length || contact.length || meetings.length || calendars.length || tools.length) result.warnings.push("OFF_SITE");

  // 4. Ghostwriting and login details.
  const ghost = findAll(text, GHOSTWRITING);
  if (ghost.length) {
    result.findings.push({ kind: "GHOSTWRITING", severity: 2, reason: "Possible ghostwriting request", matches: ghost });
    result.warnings.push("GHOSTWRITING");
  }
  const creds = findAll(text, CREDENTIALS);
  if (creds.length) {
    result.findings.push({ kind: "CREDENTIALS", severity: 3, reason: "Asked for or shared login details", matches: creds });
    result.warnings.push("CREDENTIALS");
  }

  return result;
}

// What the sender sees before a flagged message goes out.
export const WARNING_TEXT: Record<WarningKind, string> = {
  OFF_SITE: "It looks like it shares contact info or moves things off MentorsMD. Please keep calls, messages, calendars, writing and payments here.",
  LANGUAGE: "It looks like it has swearing or an insult in it. Please keep messages respectful.",
  GHOSTWRITING:
    "Mentors give feedback and guidance. They can't write essays or applications for students. Schools treat ghostwritten work as dishonest, and it's against our Community Guidelines.",
  CREDENTIALS:
    "Never share passwords or login details (AMCAS, AACOMAS, TMDSAS, email or anything else). No mentor or MentorsMD staff member will ever need them.",
};
