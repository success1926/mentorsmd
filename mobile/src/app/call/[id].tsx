import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { WebView } from "react-native-webview";
import { Btn, Card, Loading, Note, Screen, T } from "../../components/ui";
import { api, ApiError, errorText, TRY_AGAIN } from "../../lib/api";
import { RECORDING_NOTICE } from "../../lib/orders";
import { useColors } from "../../lib/theme";
import { PAGE_CLOSED, PAGE_FAILED, useAutoReopen } from "../../lib/webRetry";

// A video call. The website makes a private Daily room and a personal
// meeting token for the student or mentor on the booking (app/api/calls/
// [id]/join), from 10 minutes before the start until 30 minutes after the
// end. The recording notice comes first, as on the website (a recording can
// start by itself when the call opens). The call itself runs in Daily's page, inside the app.
export default function Call() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const c = useColors();
  const router = useRouter();
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<{ title: string; text: string } | null>(null);
  const [tries, setTries] = useState(0);
  const [joining, setJoining] = useState(false);

  // Leaves once: the Leave button and Daily's own "left" page can both ask.
  const left = useRef(false);
  const leave = () => {
    if (left.current) return;
    left.current = true;
    if (router.canGoBack()) router.back();
    else router.replace("/");
  };

  // The call's page closed by itself: join again with a new link.
  const auto = useAutoReopen();
  const fail = (text: string) => { if (left.current) return; setUrl(null); setError({ title: "Couldn’t Open the Call", text }); };
  const again = () => { setUrl(null); setError(null); setTries((n) => n + 1); };
  const closed = () => { if (left.current) return; if (auto.mayReopen()) again(); else fail(PAGE_CLOSED); };

  useEffect(() => {
    if (!joining) return;
    let on = true;
    api<{ url: string }>(`/api/calls/${encodeURIComponent(id)}/join`, { method: "POST", body: {}, late: TRY_AGAIN })
      .then((r) => { if (on) setUrl(r.url); })
      .catch((e) => { if (on) setError({ title: e instanceof ApiError && e.status && e.status < 500 ? "Can’t Join Yet" : "Couldn’t Open the Call", text: errorText(e) }); });
    return () => { on = false; };
  }, [id, joining, tries]);

  if (error)
    return (
      <Screen edges={["top", "bottom"]}>
        <T>{error.title}</T>
        <Note>{error.text}</Note>
        <Btn kind="dark" label="Try Again" onPress={() => { auto.startOver(); again(); }} />
        <Btn kind="line" label="Back" onPress={leave} />
      </Screen>
    );
  if (!joining)
    return (
      <Screen edges={["top", "bottom"]}>
        <T>Before You Join</T>
        <Note>Use a quiet spot with good internet. Your phone may ask to use your camera and microphone; choose Allow. Keep the app open and your phone unlocked during the call.</Note>
        <Card tone="tint"><Note ink>{RECORDING_NOTICE}</Note></Card>
        <Btn kind="dark" label="Join Call" onPress={() => setJoining(true)} />
        <Btn kind="line" label="Back" onPress={leave} />
      </Screen>
    );
  if (!url)
    return (
      <Screen edges={["top", "bottom"]}>
        <Loading label="Opening the call…" />
        <Btn kind="line" label="Back" onPress={leave} />
      </Screen>
    );
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.video }} edges={["top", "bottom"]}>
      <WebView
        source={{ uri: url }}
        style={{ flex: 1, backgroundColor: c.video }}
        allowsInlineMediaPlayback
        mediaPlaybackRequiresUserAction={false}
        mediaCapturePermissionGrantType="grant"
        javaScriptEnabled
        domStorageEnabled
        onContentProcessDidTerminate={closed}
        onRenderProcessGone={closed}
        onError={() => fail(PAGE_FAILED)}
        // Daily's "Leave" goes to its left-call page: close the call screen.
        onNavigationStateChange={(s) => { if (/left-meeting|\/left/i.test(s.url)) leave(); }}
      />
      <View style={{ padding: 12 }}>
        <Btn kind="red" label="Leave Call" onPress={leave} />
      </View>
    </SafeAreaView>
  );
}
