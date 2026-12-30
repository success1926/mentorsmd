import { useLocalSearchParams, useRouter } from "expo-router";
import { useRef, useState } from "react";
import { ScrollView, View, type ScrollViewInstance } from "react-native";
import { AttachPicker, FileChip, type Attached } from "../../../components/attach";
import { ErrText, MessageBox, WarningsCard, warningsOf, type Warning } from "../../../components/mentorSheets";
import { MessageList, toNewest, type Msg } from "../../../components/messages";
import { RulesBanner } from "../../../components/rules";
import { useSafetySheet } from "../../../components/safety";
import { useRefresh } from "../../../components/shared";
import { afterSend, Btn, Bubble, Card, FChip, Hdr, Link, LoadError, Loading, Note, RowV, Screen, Small } from "../../../components/ui";
import { api, ApiError, errorText, useApi } from "../../../lib/api";
import { useAuth } from "../../../lib/auth";
import { firstName } from "../../../lib/format";

type Ctx = {
  conversation: { id: string; seller: { id: string; name: string; credential: string | null; photoUrl: string | null; awayNote?: string | null } };
  safety: { iBlocked: boolean; theyBlocked: boolean; emailConfirmed: boolean; onHold: boolean };
  orders: { id: string; status: string; kind: string | null }[];
};

// One conversation with a mentor (/api/conversations/[id]/messages).
// New messages are checked every 5 seconds while it's open.
function ConfirmEmail({ onConfirmed }: { onConfirmed: () => void }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("We sent a link to your email when you signed up.");
  const resend = async () => {
    setBusy(true);
    try {
      const r = await api<{ alreadyConfirmed?: boolean }>("/api/email/send-verification", { method: "POST" });
      if (r.alreadyConfirmed) return onConfirmed();
      setNote("Sent! Open the link in the email, then come back here.");
    } catch (e) {
      setNote(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card tone="tint">
      <Note ink>Confirm your email to message mentors. {note}</Note>
      <Btn kind="line" sm label={busy ? "Sending…" : "Resend the Link"} disabled={busy} onPress={resend} />
    </Card>
  );
}
export default function Chat() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { user } = useAuth();
  const safety = useSafetySheet();
  const ctx = useApi<Ctx>(`/api/conversations/${encodeURIComponent(id)}`);
  const msgs = useApi<{ messages: Msg[] }>(`/api/conversations/${encodeURIComponent(id)}/messages`);
  const { reload: reloadMsgs } = msgs;
  useRefresh(reloadMsgs, 5_000);
  const [draft, setDraft] = useState("");
  const [file, setFile] = useState<Attached | null>(null);
  const [attaching, setAttaching] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<Warning[] | null>(null);
  const scroll = useRef<ScrollViewInstance>(null);

  const mentor = ctx.data?.conversation.seller;
  const name1 = firstName(mentor?.name);
  const blocked = ctx.data?.safety.iBlocked ? `You blocked ${name1}. Unblock them to send a message.` : ctx.data?.safety.theyBlocked ? "You can’t message this person." : "";
  // Offered only while the website would take the booking (one intro call per mentor).
  const intro = useApi<{ canBookIntro: boolean }>(mentor ? `/api/mentors/${encodeURIComponent(mentor.id)}/unlock` : null);
  useRefresh(intro.reload);
  const list = msgs.data?.messages || [];
  const hasPackage = (ctx.data?.orders || []).some((o) => ["IN_ESCROW", "COMPLETED", "RELEASED"].includes(o.status));

  const send = async (acknowledgeWarnings = false) => {
    const text = draft.trim();
    if ((!text && !file) || sending || uploading) return;
    setSending(true);
    setError(null);
    try {
      const r = await api<{ message: Msg }>(`/api/conversations/${encodeURIComponent(id)}/messages`, { body: { body: text, acknowledgeWarnings: acknowledgeWarnings || undefined, ...(file ? { attachmentUrl: file.path, attachmentName: file.name } : {}) } });
      setDraft((now) => afterSend(now, draft));
      setFile((f) => (f === file ? null : f));
      setAttaching(false);
      setWarnings(null);
      msgs.setData((d) => ({ messages: [...(d?.messages || []).filter((m) => m.id !== r.message.id), r.message] }));
    } catch (e) {
      // Keep the draft. Off-site / ghostwriting warnings can be read and sent anyway.
      const w = warningsOf(e);
      if (w) setWarnings(w);
      else {
        setError(errorText(e));
        if (e instanceof ApiError && e.data?.code === "BLOCKED_USER") ctx.reload();
      }
    } finally {
      setSending(false);
    }
  };

  const footer = ctx.data ? (
    blocked ? <Small style={{ textAlign: "center" }}>{blocked}</Small> : (
      <>
        {warnings ? <WarningsCard warnings={warnings} busy={sending} onEdit={() => setWarnings(null)} onSendAnyway={() => send(true)} /> : null}
        <ErrText>{error}</ErrText>
        {ctx.data.safety.emailConfirmed ? null : <ConfirmEmail onConfirmed={() => { setError(null); ctx.reload(); }} />}
        {mentor ? (
          <RowV gap={8}>
            {!hasPackage && intro.data?.canBookIntro ? <FChip label="Book Free Intro Call" onPress={() => router.push(`/student/book?m=${encodeURIComponent(mentor.id)}&kind=intro&name=${encodeURIComponent(mentor.name)}`)} /> : null}
            <FChip label={hasPackage ? "Book a Call" : "See Packages"} onPress={() => router.push(hasPackage ? `/student/book?m=${encodeURIComponent(mentor.id)}&kind=call&name=${encodeURIComponent(mentor.name)}` : `/profile/${mentor.id}`)} />
          </RowV>
        ) : null}
        {file ? <FileChip name={file.name} onRemove={sending ? undefined : () => setFile(null)} /> : attaching ? <AttachPicker target={{ conversationId: id }} onBusy={setUploading} onDone={(f) => { setFile(f); setAttaching(false); setError(null); }} /> : null}
        <MessageBox attached={file} onAttach={file ? undefined : { open: attaching, toggle: () => setAttaching((v) => !v) }} placeholder={`Message ${name1 || "your mentor"}`} value={draft} onChange={setDraft} onSend={() => send(false)} busy={sending} uploading={uploading} />
      </>
    )
  ) : null;

  return (
    <Screen scroll={false} footer={footer}>
      <View style={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: 8, gap: 10 }}>
        <Hdr title={mentor?.name || "Messages"} sub={mentor?.credential || undefined} />
        {mentor ? (
          <RowV style={{ justifyContent: "space-between" }}>
            <Link label="View Profile" onPress={() => router.push(`/profile/${mentor.id}`)} />
            <Link label="Report or Block" onPress={() => safety({ userId: mentor.id, name: mentor.name, conversationId: id }, () => ctx.reload())} />
          </RowV>
        ) : null}
        {mentor?.awayNote ? <Small>{mentor.awayNote}</Small> : null}
        <RulesBanner role="BUYER" />
      </View>
      <ScrollView ref={scroll} style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 20, paddingVertical: 12, gap: 8, flexGrow: 1 }} keyboardShouldPersistTaps="handled"
        onLayout={() => toNewest(scroll.current)}
        onContentSizeChange={() => toNewest(scroll.current)}>
        {(ctx.loading && !ctx.data) || (msgs.loading && !msgs.data) ? <Loading /> : null}
        {ctx.error && !ctx.data ? <LoadError error={ctx.error} onRetry={ctx.reload} title="Couldn’t Open This Conversation" /> : null}
        {msgs.error && !msgs.data ? <LoadError error={msgs.error} onRetry={msgs.reload} title="Couldn’t Load the Messages" /> : null}
        {msgs.data && !list.length ? <Bubble who="sys">Say hi. Messaging is free, and you can ask anything before you buy. Messages are checked for safety, including by an outside AI service (Anthropic).</Bubble> : null}
        <MessageList list={list} myId={user?.id} />
      </ScrollView>
    </Screen>
  );
}
