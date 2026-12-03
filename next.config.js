/** @type {import('next').NextConfig} */
const nextConfig = {
  // reCAPTCHA's site key is public by design; RECAPTCHA_SITE_KEY is
  // accepted as well so either name works in Vercel.
  // Lets instrumentation.ts run at server start (Sentry error reporting).
  experimental: { instrumentationHook: true },
  env: {
    NEXT_PUBLIC_RECAPTCHA_SITE_KEY: process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY || process.env.RECAPTCHA_SITE_KEY || "",
  },
  // Resized photos (lib/photo.ts): only our own uploaded public photos.
  images: {
    formats: ["image/webp"],
    minimumCacheTTL: 2592000, // every upload has a new address, so a month is safe
    imageSizes: [64, 128, 256, 384],
    deviceSizes: [640, 828, 1200],
    remotePatterns: process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_URL.startsWith("https://")
      ? [{ protocol: "https", hostname: new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).hostname, pathname: "/storage/v1/object/public/**" }]
      : [],
  },
  // Browser protections on every page. SAMEORIGIN (not DENY) because Admin ->
  // Website shows the draft page inside its own preview panel.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'self'; base-uri 'self'; object-src 'none'" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "geolocation=(), payment=(self), usb=()" },
        ],
      },
    ];
  },
  // Old page addresses keep working (links in old emails, bookmarks,
  // shared profiles). Query strings like ?code=... carry over automatically.
  async redirects() {
    return [
      { source: "/coaches", destination: "/mentors", permanent: true },
      { source: "/coaches/:id", destination: "/mentors/:id", permanent: true },
      { source: "/onboard-coach", destination: "/become-a-mentor/join", permanent: true },
      { source: "/signup/buyer", destination: "/signup", permanent: true },
      // The application form now lives on /become-a-mentor itself.
      { source: "/become-a-mentor/apply", destination: "/become-a-mentor#apply", permanent: false },
      // The Founders page became the Senior team page.
      { source: "/founders", destination: "/senior-team", permanent: true },
    ];
  },
};

module.exports = nextConfig;
