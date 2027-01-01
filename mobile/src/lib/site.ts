import { router } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { Alert, Linking, Platform } from "react-native";
import { SITE } from "./api";

// Opening pages of mentorsmd.com from the app.

// The pages the website lets the app open already signed in (the website's
// lib/appWeb.ts has the rule; these only save a trip).
const SIGNED_IN = ["/dashboard", "/orders", "/messages", "/calendar", "/credit", "/receipts", "/about-you"];

// Any web address in the phone's browser view. Some Android phones have no
// browser that can show a page inside an app: then their browser app opens,
// and if that fails too we say so instead of nothing happening.
export async function openWeb(url: string) {
  try {
    await WebBrowser.openBrowserAsync(url);
  } catch {
    if (Platform.OS !== "android") return; // one is already open
    await Linking.openURL(url).catch(() => Alert.alert("We Couldn’t Open the Page", `Open this in your phone’s browser: ${url}`));
  }
}

// A page in the phone's normal browser view. The person signs in there
// themselves if the page needs it.
export const openBrowser = (path: string) => openWeb(SITE + path);

// "Add to Apple Calendar" (webcal:) opens the phone's calendar app.
export const openCalendarLink = (url: string) =>
  Linking.openURL(url).catch(() => Alert.alert("No Calendar App for This Link", "This phone can’t add the calendar from here. On a computer, log in to mentorsmd.com, open Calendar and choose Google Calendar or Outlook."));

// A page of the person's own area: opens inside the app already signed in
// (app/site.tsx). Settings and public pages use the normal browser view.
export function openSite(path: string) {
  const p = path.split(/[?#]/)[0]!;
  const own = SIGNED_IN.some((x) => p === x || p.startsWith(x + "/")) && !p.startsWith("/dashboard/settings");
  if (own) router.push({ pathname: "/site", params: { path } });
  else openBrowser(path);
}
