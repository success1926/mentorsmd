"use client";

import { useEffect } from "react";
import { reportClientError } from "@/lib/clientError";

// Last resort, when even the site's main layout breaks. It replaces the
// whole page, so it has its own <html> and plain styles. Reported to
// Sentry (when it's set up) without any personal details.
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    reportClientError(error, "global");
  }, [error]);
  return (
    <html lang="en">
      <body style={{ margin: 0, minHeight: "100vh", display: "flex", alignItems: "flex-end", background: "#15112C url(/images/home/paint-plum.webp) center / cover no-repeat", color: "#fff", fontFamily: "'Hanken Grotesk', 'Segoe UI', system-ui, sans-serif" }}>
        <div style={{ padding: "48px clamp(20px, 5vw, 72px)", maxWidth: 720 }}>
          <h1 style={{ margin: "0 0 16px", fontFamily: "Newsreader, Georgia, serif", fontWeight: 300, fontSize: "clamp(40px, 7vw, 72px)", lineHeight: 1.05 }}>Something Went Wrong</h1>
          <p style={{ margin: "0 0 28px", fontSize: 18, lineHeight: 1.5 }}>We&apos;ve been told about it. Please try again in a moment.</p>
          <button onClick={() => reset()} style={{ background: "#fff", color: "#1B1834", border: 0, padding: "14px 24px", borderRadius: 8, fontSize: 16, fontWeight: 600, fontFamily: "inherit", cursor: "pointer" }}>Try Again</button>
          <a href="/" style={{ marginLeft: 20, color: "#fff", fontSize: 16 }}>Go Home</a>
        </div>
      </body>
    </html>
  );
}
