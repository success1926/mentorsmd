import { HankenGrotesk_400Regular, HankenGrotesk_500Medium, HankenGrotesk_600SemiBold, HankenGrotesk_700Bold } from "@expo-google-fonts/hanken-grotesk";
import { IBMPlexMono_700Bold } from "@expo-google-fonts/ibm-plex-mono";
import { Newsreader_300Light, Newsreader_400Regular, Newsreader_600SemiBold } from "@expo-google-fonts/newsreader";
import { useFonts } from "expo-font";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { Opening } from "../components/opening";
import { TermsGate } from "../components/rules";
import { Overlays } from "../components/ui";
import { AuthProvider } from "../lib/auth";
import { OverlayProvider } from "../lib/overlay";
import { useColors } from "../lib/theme";

// The launch screen stays until the opening animation takes over
// (components/opening.tsx).
SplashScreen.preventAutoHideAsync().catch(() => {});
SplashScreen.setOptions({ fade: true, duration: 250 });

export default function RootLayout() {
  const c = useColors();
  const [loaded, fontError] = useFonts({
    Newsreader_300Light, Newsreader_400Regular, Newsreader_600SemiBold,
    HankenGrotesk_400Regular, HankenGrotesk_500Medium, HankenGrotesk_600SemiBold, HankenGrotesk_700Bold,
    IBMPlexMono_700Bold,
  });
  // If the fonts can't load, carry on with the phone's own.
  if (!loaded && !fontError) return <View style={{ flex: 1, backgroundColor: c.bg }} />;
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <OverlayProvider>
          <StatusBar style="auto" />
          <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bg } }}>
            <Stack.Screen name="call/[id]" options={{ presentation: "fullScreenModal", animation: "fade" }} />
          </Stack>
          <Overlays />
          <TermsGate />
          <Opening />
        </OverlayProvider>
      </AuthProvider>
    </SafeAreaProvider>
  );
}
