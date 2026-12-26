// The site's small "fun moments" (Nov 18, 2026), each with its own switch. Set one to false to turn that moment
// off everywhere; the page then behaves exactly as it did before. The preview of every moment (with Keep / Remove)
// is the MentorsMD Moments page in the AdmitMD repo's mockups/mentorsmd-moments.html.
// People who ask their device for reduced motion never see any of these, whatever the switches say.
// Code: components/Moments.tsx (the pieces), lib/confetti.ts, app/moments.css.
export const MOMENTS = {
  // 1. Booking a call: the picked time gets a check stamp, a small confetti pop, and a "Booked" chip floats down.
  booking: true,
  // 2. Checkout success: the "Payment received" note on the package page flips in with confetti after paying.
  checkout: true,
  // 3. A new acceptance in Results: the badge pops and confetti bursts from it.
  acceptance: true,
  // 4. Mentor invite accepted (Become a mentor -> join): a MentorsMD badge slides onto a white coat.
  mentorWelcome: true,
  // 5. Payouts: a new paid payout counts up with a green check (once per payout, per browser).
  payout: true,
  // 6. Find a mentor: cards rise in one after another, photos zoom on hover, filter changes slide cards into place.
  mentorCards: true,
  // 7. Mentor profile: the stars fill one at a time, then the Book button pulses once.
  profileStars: true,
  // 8. How it works: the rows open one after another on their own, with a purple line that shows how far along each one is.
  howItWorks: true,
  // 9. Reviews wall: the cards drift in at slightly different times as they scroll into view.
  reviewsWall: true,
  // 10. Messages: new messages slide up, and a small "Sent" tick pops after yours sends.
  messages: true,
  // 11. Call page: a ring fills during the last hour before Join opens; then Join pulses.
  joinCountdown: true,
  // 12. Student and mentor areas: each page fades up when you move between sidebar pages.
  pageFade: true,
  // 13. Gift claim: a gift box opens and the gift rises out of it.
  giftOpen: true,

  // Public website (Nov 30, 2026). Code: components/PublicMotion.tsx and the "Public website" part of app/moments.css.
  // (14, a homepage hero rise-in, was tried and dropped on Nov 30: it felt like a second animation after the intro.)
  // 15. Sections, cards and headings fade up as they scroll into view (only ones that start below the screen).
  scrollReveal: true,
  // 16. Each public page fades up when you move between pages (the student, mentor and admin areas keep moment 12).
  publicPageFade: true,
  // 17. Buttons and cards lift a little on hover, card photos zoom slightly, and menu links get a sliding underline.
  hoverLift: true,
  // 18. Every time the homepage is opened or reloaded (not when moving to it from another page of the site): the cap logo
  //     draws itself, the headline comes into focus under it word by word with its underline, then both shrink into
  //     their places as the homepage appears (about 5.5 seconds). A click, tap or key press skips it. Never shown to
  //     search engines, link previews or people who ask for reduced motion. Code: components/FirstVisitIntro.tsx.
  //     The phone app opens the same way (mobile/src/components/opening.tsx).
  firstVisitIntro: true,
  // 19. Right after signing in (password, Google, or after the 2-step code): your initials pop up, the MentorsMD cap
  //     drops onto them with a little confetti and "You're in, <first name>", then it lifts away to show your page.
  //     Code: components/SignInWelcome.tsx.
  signInWelcome: true,
} as const;

export type Moment = keyof typeof MOMENTS;

// Classes for <html> (app/layout.tsx) so the CSS-only moments can be switched off here too. Added on the server, so
// the homepage hero animates from the very first paint with no flash.
export function momentHtmlClasses() {
  return MOMENTS.hoverLift ? "mm-hover-on" : "";
}

// Runs in <head> before the page paints (app/layout.tsx), so the intro (18) and the sign-in welcome (19) cover the
// page from the first frame instead of showing it for a moment first. Adds "mm-intro" to <html> when someone opens or reloads
// the homepage and "mm-welcome-cover" right after a sign-in. Skipped for reduced motion, bots and link previews; the intro also skips the admin editor preview.
export function momentHeadScript() {
  return `(function(){try{var d=document.documentElement,p=location.pathname;
if(matchMedia("(prefers-reduced-motion: reduce)").matches||navigator.webdriver||/bot|crawl|spider|slurp|preview|lighthouse|headless|facebookexternalhit|embedly/i.test(navigator.userAgent))return;
var w=+sessionStorage.getItem("mm-welcome")||0;
if(${MOMENTS.signInWelcome}&&w&&Date.now()-w<6e5&&!${WELCOME_SKIP.toString()}.test(p)){d.classList.add("mm-welcome-cover");return;}
if(${MOMENTS.firstVisitIntro}&&p==="/"&&self===top)d.classList.add("mm-intro");
}catch(e){}})();`;
}

// Pages where the sign-in welcome waits (still signing in, or not signed in yet).
export const WELCOME_SKIP = /^\/(login|signup|two-step|verify-email|forgot-password|reset-password|leaving)(\/|$)/;

// On, and the person hasn't asked for reduced motion. Browser only (false on the server).
export function momentOn(m: Moment) {
  if (!MOMENTS[m]) return false;
  if (typeof window === "undefined") return false;
  return !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
