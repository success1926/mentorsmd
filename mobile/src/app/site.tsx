import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { BackHandler, KeyboardAvoidingView, Platform, Pressable, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { WebView } from "react-native-webview";
import { openFileAt } from "../components/attach";
import { Grow, Icon, Link, LoadError, Loading, SS, TT } from "../components/ui";
import { api, ApiError, errorText, SITE, TRY_AGAIN } from "../lib/api";
import { useAuth } from "../lib/auth";
import { openBrowser, openCalendarLink, openWeb } from "../lib/site";
import { useColors } from "../lib/theme";
import { PAGE_CLOSED, PAGE_FAILED, useAutoReopen } from "../lib/webRetry";

// A page of mentorsmd.com, already signed in. The website gives the app a
// one-time pass (60 seconds) for this one page; the view sends it in a
// header, so nothing secret is in an address (the website's lib/appWeb.ts).
// The view is private: its login is gone when the page is closed. Only
// mentorsmd.com opens here; every other site opens in the normal browser.
const PASS_HEADER = "x-mentorsmd-app-pass";

export default function SitePage() {
  const { path: raw } = useLocalSearchParams<{ path: string }>();
  const path = typeof raw === "string" && raw.startsWith("/") ? raw : "/dashboard";
  const c = useColors();
  const router = useRouter();
  const { user, ready } = useAuth();
  const [source, setSource] = useState<{ uri: string; headers?: Record<string, string> } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tries, setTries] = useState(0);
  const view = useRef<React.ComponentRef<typeof WebView>>(null);
  const [canBack, setCanBack] = useState(false);
  // Android's back button goes back a page here first, then closes this.
  useFocusEffect(
    useCallback(() => {
      if (!canBack) return;
      const sub = BackHandler.addEventListener("hardwareBackPress", () => { view.current?.goBack(); return true; });
      return () => sub.remove();
    }, [canBack])
  );
  const leaving = useRef(false);
  const wasIn = useRef(false);
  // The page they're on now, to come back to it when it has to open again.
  const at = useRef<string | null>(null);
  const auto = useAutoReopen();
  const lastOut = useRef({ url: "", at: 0 });

  const close = () => { if (router.canGoBack()) router.back(); else router.replace("/"); };
  // Closes this and opens the page in the normal browser instead.
  const useBrowser = (p: string) => {
    if (leaving.current) return;
    leaving.current = true;
    close();
    setTimeout(() => openBrowser(p), 400);
  };

  // A new view, with a new pass (the old one only worked once).
  const again = () => { setError(null); setSource(null); setCanBack(false); setTries((n) => n + 1); };
  const fail = (text: string) => { setSource(null); setCanBack(false); setError(text); };
  // The phone ended the page's process: open it again.
  const closed = () => {
    if (!auto.mayReopen()) return fail(PAGE_CLOSED);
    again();
  };

  useEffect(() => { at.current = null; }, [path]);
  useEffect(() => {
    if (!ready) return;
    if (!user) {
      // Signed out while this page was open behind another screen: nothing to open.
      if (!wasIn.current) useBrowser(path);
      return;
    }
    wasIn.current = true;
    let on = true;
    setError(null);
    const want = at.current || path;
    api<{ pass: string }>("/api/app/web-link", { body: { path: want }, late: TRY_AGAIN })
      .then((r) => { if (on) setSource({ uri: `${SITE}/api/app/web-session`, headers: { [PASS_HEADER]: r.pass } }); })
      .catch((e) => {
        if (!on) return;
        // Not a page the app may open by itself: back to the first one.
        if (want !== path && e instanceof ApiError && e.status === 400) { at.current = null; return again(); }
        // The website wants a real sign-in for this one, or is older than the app.
        if (e instanceof ApiError && [400, 403, 404, 405].includes(e.status)) useBrowser(path);
        else setError(errorText(e));
      });
    return () => { on = false; };
  }, [path, ready, user?.id, tries]);

  const outside = (url: string) => {
    // The same tap can be reported twice.
    if (lastOut.current.url === url && Date.now() - lastOut.current.at < 1500) return;
    lastOut.current = { url, at: Date.now() };
    if (/^https?:\/\//i.test(url)) void openWeb(url);
    else if (/^webcals?:/i.test(url)) void openCalendarLink(url);
  };

  // Should this page open here? Handles the ones that shouldn't.
  const allow = (url: string): boolean => {
    if (/^(about|blob|data):/i.test(url)) return true;
    let u: URL;
    try {
      u = new URL(url);
    } catch {
      return false;
    }
    if (u.origin !== new URL(SITE).origin) {
      outside(url);
      return false;
    }
    // Files: the app asks for a 5-minute link and opens it.
    if (u.pathname.startsWith("/api/files/")) {
      if (lastOut.current.url !== url || Date.now() - lastOut.current.at > 1500) {
        lastOut.current = { url, at: Date.now() };
        openFileAt(u.pathname + u.search);
      }
      return false;
    }
    // Google doesn't allow its sign-in inside apps.
    if (u.pathname.startsWith("/api/calendar/google/")) {
      useBrowser("/dashboard/availability#calendar");
      return false;
    }
    // This login ended: the normal browser asks them to sign in.
    if (u.pathname === "/login" || u.pathname === "/two-step") {
      useBrowser(path);
      return false;
    }
    const call = /^\/calls\/([A-Za-z0-9_-]+)$/.exec(u.pathname);
    if (call) {
      router.push(`/call/${call[1]}`);
      return false;
    }
    return true;
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }} edges={["top", "bottom"]}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 20, paddingVertical: 10, borderBottomWidth: 1, borderColor: c.line }}>
        {canBack ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => view.current?.goBack()}
            style={{ width: 44, height: 44, borderRadius: 9, backgroundColor: c.surface, borderWidth: 1, borderColor: c.line, alignItems: "center", justifyContent: "center" }}>
            <Icon name="chevron-left" size={22} />
          </Pressable>
        ) : null}
        <Grow><TT>MentorsMD Website</TT><SS>Signed in as {user?.name || "you"}</SS></Grow>
        <Link label="Done" onPress={close} />
      </View>
      {error ? <View style={{ padding: 20 }}><LoadError error={error} onRetry={() => { auto.startOver(); again(); }} /></View> : !source ? <Loading label="Opening the page…" /> : (
        // Android: the page shrinks above the keyboard (iPhone does it by itself).
        <KeyboardAvoidingView style={{ flex: 1 }} enabled={Platform.OS === "android"} behavior="padding">
        <WebView
          ref={view}
          source={source}
          incognito
          style={{ flex: 1, backgroundColor: c.bg }}
          originWhitelist={["*"]}
          allowsBackForwardNavigationGestures
          javaScriptEnabled
          domStorageEnabled
          onShouldStartLoadWithRequest={(r) => (r.isTopFrame === false ? true : allow(r.url))}
          onOpenWindow={(e) => { const url = e.nativeEvent.targetUrl; if (allow(url)) setSource({ uri: url }); }}
          onFileDownload={(e) => outside(e.nativeEvent.downloadUrl)}
          onNavigationStateChange={(s) => {
            setCanBack(s.canGoBack);
            if (s.url.startsWith(`${SITE}/`) && !s.url.startsWith(`${SITE}/api/`)) at.current = s.url.slice(SITE.length);
          }}
          onContentProcessDidTerminate={closed}
          onRenderProcessGone={closed}
          onError={() => fail(PAGE_FAILED)}
          startInLoadingState
          renderLoading={() => <View style={{ position: "absolute", inset: 0, backgroundColor: c.bg }}><Loading label="Opening the page…" /></View>}
        />
        </KeyboardAvoidingView>
      )}
    </SafeAreaView>
  );
}
