import { useRouter } from "expo-router";
import { Btn, Hdr, Note, Screen, T } from "../components/ui";

// A link to a screen the app doesn't have. Without this file, Expo shows
// its own developer page.
export default function NotFound() {
  const router = useRouter();
  return (
    <Screen>
      <Hdr title="MentorsMD" />
      <T>We Couldn’t Find That Page</T>
      <Note>The link may be old, or it may only work on mentorsmd.com.</Note>
      <Btn kind="dark" label="Back to Home" onPress={() => router.dismissTo("/")} />
    </Screen>
  );
}
