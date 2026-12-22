// Writing Room on the phone (website: /dashboard/writing, lib/writing.ts).
// Students read their documents and reply to / resolve comments; writing
// the essay stays on the website. Mentors do their whole job here: tap a
// paragraph, pick the sentences to comment on, reply, resolve, and log time
// and send it back. Same routes as the website (/api/writing...).
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, Text, useColorScheme, View } from "react-native";
import { useRefresh } from "./shared";
import { openSite } from "./mentorSheets";
import { Btn, Card, Chip, Collapsible, EmptyState, Eyebrow, FChip, FChipRow, Field, FieldLabel, H, Hdr, Link, LoadError, Loading, Note, Row, Screen, Sec, Seg, Small, TT, type ChipTone } from "./ui";
import { api, errorText, useApi } from "../lib/api";
import { useOverlay } from "../lib/overlay";
import { fonts, useColors } from "../lib/theme";

type Role = "student" | "mentor";
type Summary = {
  id: string; title: string; kind: string; school: string | null; status: string; updatedAt: string; shared: boolean; openComments: number;
  shares: { mentorId: string; name: string }[]; request: { estMinutes: number; note: string | null; createdAt: string } | null;
  student?: { id: string; name: string }; access?: "comment" | "read";
};
type Thread = {
  id: string; quote: string; resolvedAt: string | null; resolvedBy: { name: string } | null; author: { id: string; name: string }; tone: number;
  replies: { id: string; body: string; createdAt: string; author: { name: string } }[];
};
type Doc = {
  doc: { id: string; title: string; kind: string; status: string; limitCount: number | null; limitUnit: string | null; student: { name: string }; shares: { mentorId: string; name: string }[] };
  viewer: "student" | "mentor"; canComment: boolean; canReply: boolean;
  drafts: { id: string; isMain: boolean; paragraphs: string[] }[];
  threads: Thread[];
  requests: { mentorName: string; estMinutes: number; note: string | null; createdAt: string }[];
  hoursLeft: Record<string, number>;
};

// Same wording as the website (lib/writingRules.ts).
const KINDS: Record<string, string> = { PERSONAL_STATEMENT: "Personal Statement", ACTIVITY: "Work and Activities Entry", SECONDARY: "Secondary Essay", INTERVIEW: "Interview Practice", NOTES: "Notes", OTHER: "Other Writing" };
export const minutesLabel = (m: number) => { const h = Math.floor(m / 60), r = m % 60; return !h ? `${r} min` : `${h} hr${r ? ` ${r} min` : ""}`; };
function status(s: string, shared: boolean, role: Role): [string, ChipTone] {
  if (s === "FINAL") return ["Final", "ok"];
  if (role === "mentor") return s === "ASKED" ? ["Asked You to Review", "warn"] : s === "BACK" ? ["Sent Back", "blue"] : ["Drafting", "plain"];
  if (!shared) return ["Only Me", "gray"];
  return s === "ASKED" ? ["Waiting on Mentor", "warn"] : s === "BACK" ? ["Mentor Replied", "blue"] : ["Drafting", "plain"];
}
const first = (n: string) => n.split(" ")[0] || n;
const day = (d: string) => new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const HL = ["#FFE7A3", "#CFE6FF", "#FCE4EC", "#DDF3E6"];
const HL_DARK = ["#5A4A16", "#1F3E63", "#4A2433", "#163A28"];

export function WritingList({ role }: { role: Role }) {
  const router = useRouter();
  const q = useApi<{ docs: Summary[]; hoursLeft?: Record<string, number> }>("/api/writing");
  useRefresh(q.reload);
  const [tab, setTab] = useState<"asked" | "all">("asked");
  const docs = q.data?.docs || [];
  const asked = docs.filter((d) => d.request);
  const list = role === "mentor" && tab === "asked" && asked.length ? asked : docs;
  return (
    <Screen>
      <Hdr title={role === "mentor" ? "Student Writing" : "Writing Room"} />
      <Note>{role === "mentor" ? "Essays your students shared with you. Tap a paragraph to comment. When you’re done, log your time and send it back." : "Read your essays and your mentors’ comments, and reply. To write or edit, use the website."}</Note>
      {q.loading && !q.data ? <Loading /> : q.error && !q.data ? <LoadError error={q.error} onRetry={q.reload} /> : null}
      {q.data && role === "mentor" && asked.length > 0 && (
        <FChipRow>
          <FChip label={`Asked ${asked.length}`} on={tab === "asked"} onPress={() => setTab("asked")} />
          <FChip label={`All ${docs.length}`} on={tab === "all"} onPress={() => setTab("all")} />
        </FChipRow>
      )}
      {q.data && !docs.length ? (
        <EmptyState title={role === "mentor" ? "Nothing Shared with You Yet" : "No Documents Yet"}>
          {role === "mentor" ? "Students with an active package can share their essays with you." : "Start writing on mentorsmd.com. Your documents show up here."}
        </EmptyState>
      ) : null}
      {list.length > 0 && (
        <View>
          {list.map((d, i) => {
            const [label, tone] = status(d.status, d.shared, role);
            const sub = role === "mentor"
              ? `${d.student?.name} · ${KINDS[d.kind] || "Writing"}${d.request ? ` · about ${minutesLabel(d.request.estMinutes)}` : ""}${d.access === "read" ? " · read-only" : ""}`
              : `${KINDS[d.kind] || "Writing"}${d.school ? ` · ${d.school}` : ""}${d.openComments ? ` · ${d.openComments} open comment${d.openComments === 1 ? "" : "s"}` : ""}`;
            return <Row key={d.id} tt={d.title} ss={sub} rr={<Chip label={label} tone={tone} />} onPress={() => router.push(`/${role}/writing/${d.id}`)} last={i === list.length - 1} />;
          })}
        </View>
      )}
      {role === "student" && <Btn kind="line" label="Write on mentorsmd.com" onPress={() => openSite("/dashboard/writing")} />}
    </Screen>
  );
}

export function WritingDocScreen({ id, role }: { id: string; role: Role }) {
  const c = useColors();
  const dark = useColorScheme() === "dark";
  const { openSheet, toast } = useOverlay();
  const q = useApi<Doc>(`/api/writing/${id}`);
  useRefresh(q.reload);
  const [open, setOpen] = useState<string | null>(null);
  const d = q.data;
  const main = d?.drafts.find((x) => x.isMain) || d?.drafts[0];
  const threads = (d?.threads || []).filter((t) => !t.resolvedAt);
  const resolved = (d?.threads || []).filter((t) => t.resolvedAt);

  // Paragraph text with each open comment's words highlighted.
  const paint = (p: string) => {
    const hits: { s: number; e: number; t: Thread }[] = [];
    for (const t of threads) {
      const i = p.replace(/\s+/g, " ").indexOf(t.quote);
      if (i >= 0) hits.push({ s: i, e: i + t.quote.length, t });
    }
    hits.sort((a, b) => a.s - b.s);
    const text = p.replace(/\s+/g, " ");
    const out: React.ReactNode[] = [];
    let at = 0;
    for (const h of hits) {
      if (h.s < at) continue;
      if (h.s > at) out.push(text.slice(at, h.s));
      out.push(<Text key={h.t.id} onPress={() => setOpen(h.t.id)} style={{ backgroundColor: (dark ? HL_DARK : HL)[h.t.tone % 4] }}>{text.slice(h.s, h.e)}</Text>);
      at = h.e;
    }
    out.push(text.slice(at));
    return out;
  };

  const comment = (p: string) => {
    if (!d?.canComment) return;
    openSheet(() => <CommentSheet paragraph={p} docId={id} onDone={() => { q.reload(); toast("Comment added"); }} />);
  };

  return (
    <Screen>
      <Hdr title={d?.doc.title || "Writing"} sub={d ? (role === "mentor" ? d.doc.student.name : KINDS[d.doc.kind]) : undefined} />
      {q.loading && !d ? <Loading /> : q.error && !d ? <LoadError error={q.error} onRetry={q.reload} /> : null}
      {d && main && (
        <>
          {role === "mentor" ? (
            <Card tone="tint">
              <TT>{first(d.doc.student.name)}’s hours with you: {minutesLabel(Object.values(d.hoursLeft)[0] || 0)} left</TT>
              {d.requests[0] ? <Note>Asked {day(d.requests[0].createdAt)} · about {minutesLabel(d.requests[0].estMinutes)}{d.requests[0].note ? `\n“${d.requests[0].note}”` : ""}</Note> : null}
              <Note>{d.canComment ? "Tap any paragraph to comment on it, or on a sentence in it." : "The package has ended. You can read, but not comment."}</Note>
            </Card>
          ) : (
            <Card tone="tint">
              <Note ink>Shared with {d.doc.shares.map((s) => first(s.name)).join(" and ") || "no one yet"}. To edit, ask for a review or share, open it on the website.</Note>
              <Link label="Open on mentorsmd.com" onPress={() => openSite(`/dashboard/writing/${id}`)} />
            </Card>
          )}

          <View style={{ backgroundColor: c.surface, borderWidth: 1, borderColor: c.line, borderRadius: 10, padding: 16, gap: 14 }}>
            {main.paragraphs.length === 0 && <Note>Nothing written yet.</Note>}
            {main.paragraphs.map((p, i) => (
              <Pressable key={i} onPress={() => comment(p)} disabled={!d.canComment} accessibilityRole={d.canComment ? "button" : undefined} accessibilityHint={d.canComment ? "Comment on this paragraph" : undefined}>
                <Text style={{ fontFamily: fonts.displayRegular, fontSize: 17, lineHeight: 27, color: c.ink }}>{paint(p)}</Text>
              </Pressable>
            ))}
          </View>

          {role === "mentor" && d.canComment && <Btn kind="dark" label="Log Time and Send Back" onPress={() => openSheet(() => <SendBackSheet docId={id} left={Object.values(d.hoursLeft)[0] || 0} name={first(d.doc.student.name)} onDone={() => { q.reload(); toast(`Sent back to ${first(d.doc.student.name)}`); }} />)} />}

          <Sec>
            <Eyebrow>Open Comments ({threads.length})</Eyebrow>
            {threads.length === 0 && <Note>{role === "mentor" && d.canComment ? "Tap a paragraph to add one." : "No open comments."}</Note>}
            {threads.map((t) => <ThreadCard key={t.id} t={t} open={open === t.id} onToggle={() => setOpen(open === t.id ? null : t.id)} canAct={d.canReply} onDone={q.reload} />)}
          </Sec>
          {resolved.length > 0 && (
            <Collapsible title="Resolved" count={resolved.length}>
              {resolved.map((t) => <ThreadCard key={t.id} t={t} open={open === t.id} onToggle={() => setOpen(open === t.id ? null : t.id)} canAct={d.canReply} onDone={q.reload} />)}
            </Collapsible>
          )}
        </>
      )}
    </Screen>
  );
}

function ThreadCard({ t, open, onToggle, canAct, onDone }: { t: Thread; open: boolean; onToggle: () => void; canAct: boolean; onDone: () => void }) {
  const c = useColors();
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const act = async (body: Record<string, string>) => {
    setBusy(true);
    setErr(null);
    try { await api(`/api/writing/threads/${t.id}`, { body }); setReply(""); onDone(); } catch (e) { setErr(errorText(e)); }
    setBusy(false);
  };
  return (
    <Card onPress={onToggle} style={{ opacity: t.resolvedAt ? 0.75 : 1 }}>
      <Text numberOfLines={open ? undefined : 2} style={{ fontFamily: fonts.displayRegular, fontSize: 14, color: c.muted, borderLeftWidth: 3, borderLeftColor: HL[t.tone % 4], paddingLeft: 8 }}>{t.quote}</Text>
      {(open ? t.replies : t.replies.slice(-1)).map((r) => (
        <View key={r.id} style={{ gap: 2 }}>
          <Small>{r.author.name} · {day(r.createdAt)}</Small>
          <Text style={{ fontFamily: fonts.body, fontSize: 15, color: c.ink }}>{r.body}</Text>
        </View>
      ))}
      {!open && t.replies.length > 1 ? <Small>{t.replies.length} messages · tap to open</Small> : null}
      {t.resolvedAt ? <Small style={{ color: c.okFg }}>✓ Resolved{t.resolvedBy ? ` by ${first(t.resolvedBy.name)}` : ""}</Small> : null}
      {open && canAct ? (
        t.resolvedAt ? (
          <View style={{ gap: 8 }}>
            {err ? <Small style={{ color: c.danger }}>{err}</Small> : null}
            <Btn sm kind="line" label="Reopen" disabled={busy} onPress={() => act({ action: "reopen" })} />
          </View>
        ) : (
          <View style={{ gap: 8 }}>
            <Field label="Reply" value={reply} onChange={setReply} multiline />
            {err ? <Small style={{ color: c.danger }}>{err}</Small> : null}
            <View style={{ flexDirection: "row", gap: 8 }}>
              <Btn sm kind="dark" label="Reply" disabled={busy || !reply.trim()} onPress={() => act({ action: "reply", body: reply.trim() })} />
              <Btn sm kind="line" label="✓ Resolve" disabled={busy} onPress={() => act({ action: "resolve" })} />
            </View>
          </View>
        )
      ) : null}
    </Card>
  );
}

// Where each sentence starts and ends. A sentence ends at . ! or ? with a
// space after it, so "3.8" and "U.S." stay whole.
function sentenceSpans(text: string) {
  const spans: { s: number; e: number }[] = [];
  let s = 0;
  for (const m of text.matchAll(/[.!?]+["'”’)\]]*\s+/g)) {
    const next = m.index + m[0].length;
    spans.push({ s, e: m.index + m[0].trimEnd().length });
    s = next;
  }
  if (s < text.length) spans.push({ s, e: text.length });
  return spans;
}

// Pick the words: the whole paragraph, or one or more sentences in a row.
function CommentSheet({ paragraph, docId, onDone }: { paragraph: string; docId: string; onDone: () => void }) {
  const c = useColors();
  const { closeSheet } = useOverlay();
  // The quote is cut straight from the paragraph: the website only takes
  // words it can find in the essay exactly as they are.
  const text = paragraph.replace(/\s+/g, " ").trim();
  const spans = sentenceSpans(text);
  const sentences = spans.map((x) => text.slice(x.s, x.e));
  const [sel, setSel] = useState<number[]>(sentences.length === 1 ? [0] : []);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const toggle = (i: number) => {
    if (!sel.length) return setSel([i]);
    const lo = Math.min(...sel), hi = Math.max(...sel);
    if (sel.includes(i)) return setSel(i === lo ? sel.filter((x) => x !== i) : i === hi ? sel.filter((x) => x !== i) : [i]);
    if (i === lo - 1 || i === hi + 1) return setSel([...sel, i]);
    setSel([i]);
  };
  const quote = sel.length ? text.slice(spans[Math.min(...sel)]!.s, spans[Math.max(...sel)]!.e) : "";
  const send = async () => {
    setBusy(true);
    setErr(null);
    try { await api(`/api/writing/${docId}/threads`, { body: { quote, body: body.trim() } }); closeSheet(); onDone(); } catch (e) { setErr(errorText(e)); setBusy(false); }
  };
  return (
    <>
      <H>Comment</H>
      <Note>{sentences.length > 1 ? "Tap the sentence (or sentences next to each other) you’re commenting on." : "You’re commenting on this paragraph."}</Note>
      {sentences.length > 1 && <Btn sm kind={sel.length === sentences.length ? "dark" : "line"} label="Whole Paragraph" onPress={() => setSel(sentences.map((_, i) => i))} />}
      <View style={{ gap: 8 }}>
        {sentences.map((s, i) => (
          <Pressable key={i} onPress={() => toggle(i)} accessibilityRole="button" accessibilityState={{ selected: sel.includes(i) }}
            style={{ borderRadius: 10, padding: 12, borderWidth: 1, borderColor: sel.includes(i) ? c.primary : c.line, backgroundColor: sel.includes(i) ? HL[0] : c.surface }}>
            <Text style={{ fontFamily: fonts.displayRegular, fontSize: 15, color: sel.includes(i) ? "#1B1834" : c.ink }}>{s}</Text>
          </Pressable>
        ))}
      </View>
      <Field label="Your Comment" value={body} onChange={setBody} multiline />
      {err ? <Small style={{ color: c.danger }}>{err}</Small> : null}
      <Btn kind="dark" label={busy ? "Saving…" : "Comment"} disabled={busy || !quote || !body.trim()} onPress={send} />
    </>
  );
}

function SendBackSheet({ docId, left, name, onDone }: { docId: string; left: number; name: string; onDone: () => void }) {
  const c = useColors();
  const { closeSheet } = useOverlay();
  const opts = ["30 min", "1 hr", "Don’t log time"].filter((o) => o !== "30 min" || left >= 30).filter((o) => o !== "1 hr" || left >= 60);
  const [pick, setPick] = useState(opts[0]!);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const minutes = pick === "1 hr" ? 60 : pick === "30 min" ? 30 : 0;
  return (
    <>
      <H>Log Time and Send Back</H>
      <Note>The time comes out of {name}’s hours with you ({minutesLabel(left)} left) and shows in the package’s hours log. {name} gets an email that you’re done.</Note>
      <View style={{ gap: 6 }}>
        <FieldLabel>Time Spent</FieldLabel>
        <Seg options={opts.map((o): [string, string] => [o, o])} value={pick} onChange={setPick} />
      </View>
      <Field label={`Note to ${name} (Optional)`} value={note} onChange={setNote} multiline />
      {err ? <Small style={{ color: c.danger }}>{err}</Small> : null}
      <Btn kind="dark" label={busy ? "Sending…" : "Send Back"} disabled={busy} onPress={async () => {
        setBusy(true);
        setErr(null);
        try { await api(`/api/writing/${docId}/send-back`, { body: { minutes, note } }); closeSheet(); onDone(); } catch (e) { setErr(errorText(e)); setBusy(false); }
      }} />
    </>
  );
}
