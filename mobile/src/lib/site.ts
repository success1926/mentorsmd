import { router } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { SITE } from "./api";

// Opening pages of mentorsmd.com from the app.

// The pages the website lets the app open already signed in (the website's
// lib/appWeb.ts has the rule; these only save a trip).
const SIGNED_IN = ["/dashboard", "/orders", "/messages", "/calendar", "/credit", "/receipts", "/about-you"];

// A page in the phone's normal browser view. The person signs in there
// themselves if the page needs it.
export const openBrowser = (path: string) => WebBrowser.openBrowserAsync(SITE + path).catch(() => {});

// A page of the person's own area: opens inside the app already signed in
// (app/site.tsx). Settings and public pages use the normal browser view.
export function openSite(path: string) {
  const p = path.split(/[?#]/)[0]!;
  const own = SIGNED_IN.some((x) => p === x || p.startsWith(x + "/")) && !p.startsWith("/dashboard/settings");
  if (own) router.push({ pathname: "/site", params: { path } });
  else openBrowser(path);
}
