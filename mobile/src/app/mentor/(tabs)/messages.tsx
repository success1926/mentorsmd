import { useRouter } from "expo-router";
import { View } from "react-native";
import { ConvoRow } from "../../../components/messages";
import { useRefresh } from "../../../components/shared";
import { EmptyState, LoadError, Loading, Screen, T } from "../../../components/ui";
import { useApi } from "../../../lib/api";
import { useAuth } from "../../../lib/auth";
import { fmtDayShort } from "../../../lib/format";
import { shortHours } from "../../../lib/orders";

// The mentor's conversations (/api/conversations), most recent first, with
// the same line under each name as the website's inbox.
function contextLine(cv: any, userId: string) {
  const pkg = cv.context?.package;
  if (pkg) return `${pkg.title} · ${shortHours(pkg.minutesLeft)} left${pkg.count > 1 ? ` (+${pkg.count - 1} more)` : ""}`;
  const intro = cv.context?.introCallAt;
  if (intro) return `No package yet · intro call booked ${fmtDayShort(intro)}`;
  const last = cv.messages?.[0];
  if (last && last.senderId === userId) return "Waiting for a reply";
  return null;
}

export default function MentorMessages() {
  const router = useRouter();
  const { user } = useAuth();
  const q = useApi<{ conversations: any[] }>("/api/conversations");
  // Checked again every 15 seconds while this tab is open.
  useRefresh(q.reload, 15_000, q.poll);
  const list = q.data?.conversations || [];
  return (
    <Screen>
      <T>Messages</T>
      {q.loading && !q.data ? <Loading /> : q.error && !q.data ? <LoadError error={q.error} onRetry={q.reload} title="Couldn’t Load Your Messages" /> : !list.length ? (
        <EmptyState title="No Messages Yet">When a student writes to you, the conversation shows up here.</EmptyState>
      ) : (
        <View>
          {list.map((cv, i) => {
            const last = cv.messages?.[0];
            return (
              <ConvoRow key={cv.id} name={cv.buyer?.name || "Student"} photo={cv.buyer?.photoUrl} context={contextLine(cv, user?.id || "")} last={last} myId={user?.id} unread={cv.sellerUnread > 0} at={last?.createdAt || cv.createdAt}
                onPress={() => router.push(`/mentor/chat/${cv.id}`)} end={i === list.length - 1} />
            );
          })}
        </View>
      )}
    </Screen>
  );
}
