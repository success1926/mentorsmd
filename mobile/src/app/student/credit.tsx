import { useRouter } from "expo-router";
import { View } from "react-native";
import { useRefresh } from "../../components/shared";
import { Btn, EmptyState, Eyebrow, Hdr, KV, LoadError, Loading, Note, Screen, Sec, Small, Stat } from "../../components/ui";
import { dollars, useApi } from "../../lib/api";
import { useColors } from "../../lib/theme";
import { fmtDay } from "../../lib/format";

type Entry = { id: string; amountCents: number; reason: string; note: string | null; createdAt: string; packageTitle: string | null };
// Same words as the website's credit page (CREDIT_REASON_LABEL).
const REASON: Record<string, string> = {
  DISPUTE_REFUND: "Refund as credit (dispute)",
  ADMIN_ADJUST: "Adjusted by the MentorsMD team",
  SPENT: "Used at checkout",
  SPENT_REVERSED: "Given back (checkout not completed)",
  GIFT: "Gift",
  CHARGEBACK_HOLD: "On hold (gift payment disputed)",
  CHARGEBACK_RELEASED: "Hold lifted",
};

// MentorsMD credit (/api/me/credit): the balance and the last 20 entries.
export default function Credit() {
  const c = useColors();
  const router = useRouter();
  const q = useApi<{ balanceCents: number; entries: Entry[] }>("/api/me/credit");
  useRefresh(q.reload);
  const d = q.data;
  return (
    <Screen>
      <Hdr title="MentorsMD Credit" />
      {q.loading && !d ? <Loading /> : null}
      {q.error && !d ? <LoadError error={q.error} onRetry={q.reload} title="Couldn’t Load Your Credit" /> : null}
      {d ? (
        <>
          <View style={{ flexDirection: "row" }}><Stat label="Your Balance" value={dollars(d.balanceCents)} /></View>
          <Note>Used automatically at checkout, with any mentor. It never expires, and it can’t be cashed out.</Note>
          <Btn kind="line" label={d.balanceCents > 0 ? "Use It with a Mentor" : "Find a Mentor"} onPress={() => router.push("/student/find")} />
          <Sec>
            <Eyebrow>History</Eyebrow>
            {d.entries.length ? (
              <View>
                {d.entries.map((e, i) => (
                  <View key={e.id} style={{ paddingVertical: 10, borderBottomWidth: i === d.entries.length - 1 ? 0 : 1, borderColor: c.rule }}>
                    <KV k={`${REASON[e.reason] || "Credit"}${e.packageTitle ? ` · ${e.packageTitle}` : ""}`} v={`${e.amountCents > 0 ? "+" : "−"}${dollars(Math.abs(e.amountCents))}`} vColor={e.amountCents > 0 ? c.okFg : undefined} kInk />
                    <Small>{fmtDay(e.createdAt)}{e.note && e.reason !== "SPENT" ? ` · ${e.note}` : ""}</Small>
                  </View>
                ))}
              </View>
            ) : <EmptyState title="No Credit Yet">If a package is refunded, the refund comes back to you as MentorsMD credit and shows here, and so does credit a parent or guardian gives you.</EmptyState>}
          </Sec>
          <Small>Refunds on packages always come back as credit, never to the card.</Small>
        </>
      ) : null}
    </Screen>
  );
}
