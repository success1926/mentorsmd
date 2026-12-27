"use client";

import { useEffect, useState } from "react";
import Script from "next/script";
import { usePathname } from "next/navigation";
import { useSession } from "next-auth/react";
import { googleAllowed } from "@/components/GoogleAnalytics";

// Google Tag Manager: tags are added and changed at tagmanager.google.com, not
// in this code. It starts under the same privacy rules as Google Analytics
// (live site, public pages, logged-out visitors, Do Not Track respected).
//
// Unlike Google Analytics it has no off switch once it has loaded, and the
// site moves between pages without reloading. So the login and sign-up pages
// check tagManagerLoaded() and open the account with a full page load, which
// leaves Tag Manager behind. That's also why Google's <noscript> copy isn't
// used: it would run on every page, account pages included.

const GTM_ID = "GTM-K9RQTJXR";

export const tagManagerLoaded = () => typeof window !== "undefined" && !!(window as any).google_tag_manager?.[GTM_ID];

export function GoogleTagManager() {
  const pathname = usePathname() || "/";
  const { status } = useSession();
  const [started, setStarted] = useState(false);

  useEffect(() => {
    if (googleAllowed(status, pathname)) setStarted(true);
  }, [status, pathname]);

  if (!started) return null;
  return (
    <Script id="google-tag-manager" strategy="afterInteractive">
      {`(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':
new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],
j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=
'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);
})(window,document,'script','dataLayer','${GTM_ID}');`}
    </Script>
  );
}
