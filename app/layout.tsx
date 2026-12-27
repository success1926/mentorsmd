import type { Metadata, Viewport } from "next";
import { Hanken_Grotesk, IBM_Plex_Mono, Newsreader } from "next/font/google";
import "./globals.css";
import "./moments.css";
import "./styles/public.css";
import "./styles/areas.css";
import { Providers } from "./providers";
import { TopNav } from "@/components/TopNav";
import { Footer } from "@/components/Footer";
import { AccountGate } from "@/components/AccountGate";
import { Tracker } from "@/components/Tracker";
import { PostHogAnalytics } from "@/components/PostHogAnalytics";
import { GoogleAnalytics } from "@/components/GoogleAnalytics";
import { GoogleTagManager } from "@/components/GoogleTagManager";
import { SitePreviewBar } from "@/components/website/SitePreviewBar";
import { SiteEditButtons } from "@/components/website/SiteEditButtons";
import { siteUrl } from "@/lib/siteUrl";
import { hasReviewWall } from "@/lib/reviewWall";
import { momentHeadScript, momentHtmlClasses } from "@/lib/moments";
import { SignInWelcome } from "@/components/SignInWelcome";
import { PublicMotion } from "@/components/PublicMotion";

// This is what actually determines how the site looks when someone
// finds it via Google on their phone - the title/description below are
// what shows in the search result itself, and the openGraph block is
// what shows if a link gets shared in a text or on social media (a
// proper preview card instead of a bare link).
export const metadata: Metadata = {
  // Makes the link-preview image (app/opengraph-image.png) a full
  // https://mentorsmd.com/... address, which texts and social apps need.
  metadataBase: new URL(siteUrl()),
  // As on AdmitMD: "MentorsMD | what we do" on the homepage, "Page | MentorsMD" everywhere else.
  title: { default: "MentorsMD | Medical School Admissions Mentors, Vetted by Our Senior Team", template: "%s | MentorsMD" },
  description:
    "One-on-one medical school admissions help from vetted med students, residents, gap-year students and more: personal statements, secondaries, MMI and interview prep, MCAT strategy and school lists.",
  manifest: "/manifest.json", // lets someone "Add to Home Screen" on their phone
  openGraph: {
    // No title or text here, so each page's own are used in link previews.
    type: "website",
  },
};

// themeColor lives in a separate `viewport` export as of newer Next.js
// versions, rather than inside `metadata` - this is what colors the
// phone's browser toolbar to match the brand.
export const viewport: Viewport = {
  themeColor: "#5536D6",
};

// Brand fonts, self-hosted by Next.js (no request to Google at page load). The same three as AdmitMD:
// Newsreader = headlines and mentor names; Hanken Grotesk = everything else; IBM Plex Mono = the small
// capital labels above headings.
const display = Newsreader({ subsets: ["latin"], weight: ["300", "400", "500", "600"], style: ["normal", "italic"], adjustFontFallback: false, variable: "--font-display-loaded", display: "swap" });
const body = Hanken_Grotesk({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-body-loaded", display: "swap" });
const mono = IBM_Plex_Mono({ subsets: ["latin"], weight: ["400", "500", "700"], variable: "--font-mono-loaded", display: "swap" });

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Nov 18 2026: the Reviews link shows in the top bar and footer only once
  // there are enough reviews/testimonials for the wall (REVIEW_WALL_MIN in
  // lib/reviewWall.ts). The /reviews page itself keeps working either way.
  const showReviews = await hasReviewWall().catch(() => false);
  return (
    <html lang="en" data-scroll-behavior="smooth" className={`${display.variable} ${body.variable} ${mono.variable} ${momentHtmlClasses()}`} suppressHydrationWarning>
      <head>
        {/* Moments 18 and 19: decides before the first paint whether the intro or sign-in welcome covers the page. */}
        <script dangerouslySetInnerHTML={{ __html: momentHeadScript() }} />
      </head>
      <body>
        <Providers>
          <SitePreviewBar />
          <a href="#main" className="skip-link">Skip to Content</a>
          <TopNav showReviews={showReviews} />
          <AccountGate />
          <Tracker />
          <PostHogAnalytics />
          <GoogleAnalytics />
          <GoogleTagManager />
          <PublicMotion />
          <SignInWelcome />
          <main id="main" tabIndex={-1} className="site-main">{children}</main>
          <Footer showReviews={showReviews} />
          <SiteEditButtons />
        </Providers>
      </body>
    </html>
  );
}
