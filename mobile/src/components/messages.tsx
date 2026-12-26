import { View } from "react-native";
import { fonts, useColors } from "../lib/theme";
import { ago, fmtDay, fmtTime, initialsOf } from "../lib/format";
import { FileChip, openMessageFile } from "./attach";
import { Av, Bubble, Row, Small, SS, TT } from "./ui";

// The message pieces the student and mentor screens share: one line of the
// Messages list, and the messages inside a conversation.

export type Msg = { id: string; body: string; senderId: string; attachmentName: string | null; attachmentUrl: string | null; createdAt: string; orderId: string | null; sender?: { name: string; role: string } };

// One conversation in the Messages list: who, the package or intro call,
// the last message (darker while unread) and when.
export function ConvoRow({ name, photo, context, last, myId, unread, at, onPress, end }: {
  name: string; photo?: string | null; context?: string | null; last?: { body: string; senderId: string; attachmentName: string | null } | null; myId?: string; unread: boolean; at: string; onPress: () => void; end?: boolean;
}) {
  const c = useColors();
  const preview = last ? `${last.senderId === myId ? "You: " : ""}${last.body || (last.attachmentName ? `Sent a file: ${last.attachmentName}` : "")}` : "No messages yet";
  return (
    <Row left={<Av init={initialsOf(name)} photo={photo} size={40} />}
      tt={<TT numberOfLines={1}>{name}</TT>}
      ss={
        <View style={{ gap: 1 }}>
          {context ? <SS numberOfLines={1} style={{ color: c.deep }}>{context}</SS> : null}
          <SS numberOfLines={1} style={unread ? { color: c.ink, fontFamily: fonts.bodyMedium } : undefined}>{preview}</SS>
        </View>
      }
      rr={<View style={{ alignItems: "flex-end", gap: 4 }}><SS>{ago(at)}</SS>{unread ? <View accessibilityLabel="Unread" style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: c.primary }} /> : null}</View>}
      chevron={false} last={end} onPress={onPress} />
  );
}

// Shows the newest message. Again a moment later, because Android can call
// this before the messages have taken their full height.
export function toNewest(list: { scrollToEnd: (o: { animated: boolean }) => void } | null) {
  list?.scrollToEnd({ animated: false });
  setTimeout(() => list?.scrollToEnd({ animated: false }), 120);
}

// The messages of a conversation, with the day above each new day and the
// time under each message.
export function MessageList({ list, myId }: { list: Msg[]; myId?: string }) {
  let lastDay = "";
  return (
    <>
      {list.map((m) => {
        const day = fmtDay(m.createdAt);
        const showDay = day !== lastDay;
        lastDay = day;
        const mine = m.senderId === myId;
        const staff = m.sender?.role === "ADMIN";
        const side = staff ? "center" : mine ? "flex-end" : "flex-start";
        return (
          <View key={m.id} style={{ gap: 4 }}>
            {showDay ? <Small style={{ textAlign: "center", marginTop: 6 }}>{day}</Small> : null}
            {m.body || staff ? <Bubble who={staff ? "sys" : mine ? "me" : "them"}>{staff ? "MentorsMD team: " : ""}{m.body}</Bubble> : null}
            {m.attachmentUrl ? <FileChip name={m.attachmentName || "Attachment"} align={side} onOpen={() => openMessageFile(m.id)} /> : null}
            <Small style={{ alignSelf: side, fontSize: 11 }}>{fmtTime(m.createdAt)}</Small>
          </View>
        );
      })}
    </>
  );
}
