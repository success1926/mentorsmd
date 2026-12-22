import type { ReactNode } from "react";
import { Text, View } from "react-native";
import { dollars } from "../lib/api";
import { fmtDay } from "../lib/format";
import { type HourEntry, hoursSummary, shortHours } from "../lib/orders";
import { fonts, useColors } from "../lib/theme";
import { FileChip, openMessageFile, openWorkFile } from "./attach";
import { Bar, Card, Chip, Collapsible, Eyebrow, Icon, Note, Row, RowV, Sec, SecH, Small, SS, Stat3, TT } from "./ui";

// The parts of a package page that look the same for the student and the
// mentor. Each side adds its own facts and buttons.

export const KIND_LABEL: Record<string, string> = { HOURLY: "Hourly", BUNDLE: "Hour Bundle", SPECIALIZED: "Specialized Package", PAY_PER_CALL: "Pay-Per-Call" };

// Hours left, the bar, and used / held / booked.
export function HoursCard({ h, rateCents, children }: { h: ReturnType<typeof hoursSummary>; rateCents: number | null; children?: ReactNode }) {
  const c = useColors();
  return (
    <Card>
      <SecH><TT>Hours</TT>{rateCents ? <SS>{dollars(rateCents)} an hour</SS> : null}</SecH>
      <RowV style={{ alignItems: "baseline" }} gap={6}>
        <Text style={{ fontFamily: fonts.bodyBold, fontSize: 30, color: c.ink }}>{shortHours(h.left)}</Text>
        <SS>left of {shortHours(h.purchased)}</SS>
      </RowV>
      <Bar pct={h.purchased ? ((h.purchased - h.left) / h.purchased) * 100 : 0} />
      <RowV gap={8}>
        <Stat3 value={shortHours(h.used)} label="Hours Used" />
        <Stat3 value={String(h.callsHeld)} label="Calls Held" />
        <Stat3 value={shortHours(h.reserved)} label="Booked" />
      </RowV>
      {children}
    </Card>
  );
}

// Every held call and block of written work.
export function HoursLog({ entries, empty }: { entries: HourEntry[]; empty: string }) {
  const c = useColors();
  if (!entries.length)
    return (
      <Sec>
        <Eyebrow>Hours Log</Eyebrow>
        <Note>{empty}</Note>
      </Sec>
    );
  return (
    <Collapsible title="Hours Log" count={entries.length}>
      <View>
        {entries.map((e, i) => (
          <View key={e.id} style={{ paddingVertical: 10, gap: 2, opacity: e.voidedAt ? 0.55 : 1, borderBottomWidth: i === entries.length - 1 ? 0 : 1, borderColor: c.rule }}>
            <RowV gap={8}><Chip label={e.type === "CALL" ? "Call" : "Written"} tone={e.type === "CALL" ? "plain" : "gray"} /><TT style={{ fontSize: 14 }}>{e.minutes} min · {fmtDay(e.workDate)}</TT></RowV>
            {e.loggedBy?.name || e.type === "CALL" ? <Small>{e.loggedBy?.name ? `Logged by ${e.loggedBy.name}` : "Added automatically"}</Small> : null}
            {e.fileUrl && !e.voidedAt ? <FileChip name={e.fileName || "File"} onOpen={() => openWorkFile(e.id)} /> : null}
            {e.note ? <Note>{e.note}</Note> : null}
            {e.voidedAt ? <Small>Taken back (doesn’t count)</Small> : null}
          </View>
        ))}
      </View>
    </Collapsible>
  );
}

// Files sent in this package's messages. `them` is the other person.
export function SharedFiles({ files, themId, them }: { files: { id: string; attachmentName: string | null; createdAt: string; senderId: string }[]; themId: string; them: string }) {
  if (!files.length) return null;
  return (
    <Sec>
      <Eyebrow>Shared Files</Eyebrow>
      <View>
        {files.map((f, i) => (
          <Row key={f.id} left={<Icon name="paperclip" size={16} />} tt={f.attachmentName || "File"} ss={`${f.senderId === themId ? them : "You"} · ${fmtDay(f.createdAt)}`} onPress={() => openMessageFile(f.id)} last={i === files.length - 1} />
        ))}
      </View>
    </Sec>
  );
}
