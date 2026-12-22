import { useRouter } from "expo-router";
import { View } from "react-native";
import { ConvoRow } from "../../../components/messages";
import { useRefresh } from "../../../components/shared";
import { EmptyState, LoadError, Loading, Screen, Small, T } from "../../../components/ui";
import { useApi } from "../../../lib/api";
import { useAuth } from "../../../lib/auth";
import { shortHours } from "../../../lib/orders";
import { fmtDateTime } from "../../../lib/format";

type Convo = {
  id: string;
  buyerUnread: number;
  createdAt: string;
  seller: { id: string; name: string; photoUrl: string | null; credential: string | null };
  messages: { body: string; senderId: string; attachmentName: string | null; createdAt: string }[];
  context: { package: { id: string; title: string; minutesLeft: number } | null; introCallAt: string | null };
};

// Messages (/api/conversations): one conversation per mentor, newest first.
// Checked again every 15 seconds while this tab is open.
export default function Messages() {
  const router = useRouter();
  const { user } = useAuth();
  const list = useApi<{ conversations: Convo[] }>("/api/conversations");
  useRefresh(list.reload, 15_000);
  const rows = list.data?.conversations || [];
  return (
    <Screen>
      <T>Messages</T>
      {list.loading && !list.data ? <Loading /> : null}
      {list.error && !list.data ? <LoadError error={list.error} onRetry={list.reload} title="Couldn’t Load Your Messages" /> : null}
      {list.data && !rows.length ? (
        <EmptyState title="No Messages Yet" action={{ label: "Find a Mentor", onPress: () => router.push("/student/find") }}>
          Messaging is free. Ask a mentor anything before you buy.
        </EmptyState>
      ) : null}
      {rows.length ? (
        <View>
          {rows.map((cv, i) => {
            const last = cv.messages[0];
            const ctx = cv.context.package ? `${cv.context.package.title} · ${shortHours(cv.context.package.minutesLeft)} left` : cv.context.introCallAt ? `Intro call ${fmtDateTime(cv.context.introCallAt)}` : "";
            return (
              <ConvoRow key={cv.id} name={cv.seller.name} photo={cv.seller.photoUrl} context={ctx} last={last} myId={user?.id} unread={cv.buyerUnread > 0} at={last?.createdAt || cv.createdAt}
                onPress={() => router.push(`/student/chat/${cv.id}`)} end={i === rows.length - 1} />
            );
          })}
        </View>
      ) : null}
      <Small>Keep payments and contact details on MentorsMD. Messages are checked for safety.</Small>
    </Screen>
  );
}
