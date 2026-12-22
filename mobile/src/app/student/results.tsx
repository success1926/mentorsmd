import { useState } from "react";
import { View } from "react-native";
import { useRefresh } from "../../components/shared";
import { Btn, Card, Chip, Chips, EmptyState, FChip, Field, FieldLabel, H, Hdr, Link, LoadError, Loading, Note, Row, Screen, Small } from "../../components/ui";
import { api, ApiError, errorText, useApi } from "../../lib/api";
import { useOverlay } from "../../lib/overlay";
import { useColors } from "../../lib/theme";

// Same list as the website's lib/cycleResults.ts.
const STATUSES: [string, string][] = [["APPLIED", "Applied"], ["SECONDARY", "Secondary Received"], ["INTERVIEW_INVITE", "Interview Invite"], ["INTERVIEWED", "Interviewed"], ["WAITLISTED", "Waitlisted"], ["ACCEPTED", "Accepted"], ["REJECTED", "Rejected"], ["WITHDRAWN", "Withdrawn"], ["MATRICULATING", "Matriculating"]];
const statusLabel = (v: string) => STATUSES.find((s) => s[0] === v)?.[1] || v;
const tone = (v: string) => (v === "ACCEPTED" || v === "MATRICULATING" ? "ok" : v === "REJECTED" || v === "WITHDRAWN" ? "gray" : v === "WAITLISTED" ? "warn" : "plain");
type Result = { id: string; cycle: number; school: string; status: string; note: string | null; mentorIds: string[]; appliedOn?: string | null; interviewOn?: string | null; decisionOn?: string | null };
// Dates set on the website, sent back as they are (YYYY-MM-DD) so saving here doesn't clear them.
const ymd = (v?: string | null) => (v ? v.slice(0, 10) : null);

// Cycle results (/api/me/cycle-results): one row per school.
export default function Results() {
  const { openSheet } = useOverlay();
  const q = useApi<{ results: Result[]; mentors: { id: string; name: string }[] }>("/api/me/cycle-results");
  useRefresh(q.reload);
  const off = q.error && !q.data && /not found/i.test(q.error);
  const edit = (r?: Result) => openSheet(() => <ResultSheet r={r} onSaved={q.reload} />);
  const rows = q.data?.results || [];
  return (
    <Screen>
      <Hdr title="Cycle Results" />
      <Note>Tell us how your cycle went, one school at a time. Mentors see results from their own students only.</Note>
      {q.loading && !q.data ? <Loading /> : null}
      {off ? <Card tone="tint"><Note ink>Cycle results aren’t open yet. We’ll let you know when you can add them.</Note></Card> : q.error && !q.data ? <LoadError error={q.error} onRetry={q.reload} /> : null}
      {q.data ? (
        <>
          {rows.length ? (
            <View>
              {rows.map((r, i) => <Row key={r.id} tt={r.school} ss={`${r.cycle} cycle${r.note ? ` · ${r.note}` : ""}`} rr={<Chip label={statusLabel(r.status)} tone={tone(r.status)} />} onPress={() => edit(r)} last={i === rows.length - 1} />)}
            </View>
          ) : <EmptyState title="No Schools Yet">Add each school you applied to, and update it as you hear back.</EmptyState>}
          <Btn kind="line" label="Add a School" onPress={() => edit()} />
        </>
      ) : null}
    </Screen>
  );
}

function ResultSheet({ r, onSaved }: { r?: Result; onSaved: () => void }) {
  const c = useColors();
  const { closeSheet, toast } = useOverlay();
  const y = new Date().getFullYear();
  // An older result keeps its own year in the list.
  const cycles = [...new Set([...(r?.cycle ? [r.cycle] : []), y - 1, y, y + 1, y + 2])].sort((a, b) => a - b).map(String);
  const [cycle, setCycle] = useState(String(r?.cycle || y + 1));
  const [school, setSchool] = useState(r?.school || "");
  const [status, setStatus] = useState(r?.status || "APPLIED");
  const [note, setNote] = useState(r?.note || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      closeSheet();
      onSaved();
      toast(done);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const save = () => run(() => api("/api/me/cycle-results", { body: { id: r?.id, cycle: Number(cycle), school: school.trim(), status, note: note.trim(), mentorIds: r?.mentorIds || [], appliedOn: ymd(r?.appliedOn), interviewOn: ymd(r?.interviewOn), decisionOn: ymd(r?.decisionOn) } }), "Saved");
  return (
    <>
      <H>{r ? "Edit School" : "Add a School"}</H>
      <View style={{ gap: 6 }}>
        <FieldLabel>Cycle (the Year You’d Start Medical School)</FieldLabel>
        <Chips>{cycles.map((x) => <FChip key={x} label={x} on={x === cycle} onPress={() => setCycle(x)} />)}</Chips>
      </View>
      <Field label="Medical School" value={school} onChange={setSchool} />
      <View style={{ gap: 6 }}>
        <FieldLabel>Status</FieldLabel>
        <Chips>{STATUSES.map(([v, l]) => <FChip key={v} label={l} on={v === status} onPress={() => setStatus(v)} />)}</Chips>
      </View>
      <Field label="Note (Optional)" value={note} onChange={setNote} multiline />
      {error ? <Small style={{ color: c.danger }}>{error}</Small> : null}
      <Btn kind="dark" label={busy ? "Saving…" : "Save"} disabled={busy || !school.trim()} onPress={save} />
      {r ? <Link red label="Remove This School" onPress={() => run(() => api(`/api/me/cycle-results?id=${encodeURIComponent(r.id)}`, { method: "DELETE" }), "Removed")} /> : null}
      <Btn kind="line" label="Cancel" onPress={closeSheet} />
    </>
  );
}
