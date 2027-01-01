"use client";

import { titleCase } from "@/lib/titleCase";
import { useCallback, useEffect, useMemo, useState } from "react";
import { LoadFailed } from "@/components/LoadFailed";
import Link from "next/link";
import { Alert, Collapsible, Icon, ICONS, SaveStatus } from "@/components/ui";
import { SettingsSection } from "@/components/SettingsSection";
import { useConfirm } from "@/components/ConfirmDialog";
import { fmtDateTime } from "@/lib/format";
import { useUnsavedForm } from "@/lib/hooks/useUnsavedForm";
import { BOOKING_WINDOW_OPTIONS, BUFFER_OPTIONS, NOTICE_OPTIONS, WEEKDAY_NAMES, WeeklyHours, bookingWindowFor, bookingWindowLabel } from "@/lib/schedule";
import { CANCEL_CUTOFF_HOURS } from "@/lib/calls";
import { browserTimeZone, dayInZone, fmtDayLabel, timeZoneList } from "@/lib/tz";

// The one-click "Connect Google Calendar" button stays hidden until Google
// verifies the app (until then mentors would see Google's "unverified app"
// warning). Set NEXT_PUBLIC_GOOGLE_CALENDAR_CONNECT=true in Vercel to show
// it. Mentors can still paste their calendar's secret link meanwhile, and
// anyone already connected keeps their connection and Disconnect button.
const GOOGLE_CONNECT_ON = process.env.NEXT_PUBLIC_GOOGLE_CALENDAR_CONNECT === "true";

type Msg = { ok: boolean; text: string } | null;

const zoneLabel = (z: string) => z.replace(/_/g, " ");

export function TimeZoneSelect({ value, onChange, id }: { value: string; onChange: (tz: string) => void; id?: string }) {
  const zones = useMemo(() => {
    const list = timeZoneList();
    return value && !list.includes(value) ? [value, ...list] : list;
  }, [value]);
  return (
    <select id={id} className="input" value={value} onChange={(e) => onChange(e.target.value)} style={{ marginBottom: 0, maxWidth: 360 }}>
      {!value && <option value="">Choose Your Time Zone</option>}
      {zones.map((z) => (
        <option key={z} value={z}>{zoneLabel(z)}</option>
      ))}
    </select>
  );
}

// Everyone: the time zone used for reminders and emails.
export function TimeZoneCard({ initial, onSaved }: { initial: string | null; onSaved?: () => void }) {
  const [tz, setTz] = useState(initial || "");
  const [save_, setSave] = useState<{ state: "idle" | "saving" | "saved" | "error"; error?: string }>({ state: "idle" });
  const detected = browserTimeZone();
  async function save(value: string) {
    setSave({ state: "saving" });
    const res = await fetch("/api/profile", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ timeZone: value }) }).catch(() => Response.error());
    const d = await res.json().catch(() => ({}));
    setSave(res.ok ? { state: "saved" } : { state: "error", error: d.error || "Couldn't save" });
    if (res.ok) onSaved?.();
  }
  return (
    <div className="stack-sm">
      <label className="field-label" htmlFor="tz-select">Your Time Zone</label>
      <span className="text-secondary small">Used for call reminders (8am on the day of a call) and the times in our emails. The site itself shows times in your device&apos;s time zone.</span>
      <div className="row-wrap">
        <TimeZoneSelect id="tz-select" value={tz} onChange={(v) => { setTz(v); setSave({ state: "idle" }); }} />
        <button className="btn btn-primary btn-sm" disabled={!tz || tz === initial || save_.state === "saving"} onClick={() => save(tz)}>Save Changes</button>
        {detected && detected !== tz && (
          <button className="btn btn-ghost btn-sm" onClick={() => { setTz(detected); save(detected); }}>Use {zoneLabel(detected)}</button>
        )}
        <SaveStatus state={save_.state} error={save_.error} />
      </div>
    </div>
  );
}

// ---------- Mentor: weekly call hours ----------

const DEFAULT_WINDOW: [string, string] = ["18:00", "21:00"];

export function CallHoursCard({ profile, onSaved }: { profile: any; onSaved?: () => void }) {
  const [hours, setHours] = useState<WeeklyHours>(() => (profile.weeklyHours as WeeklyHours) || {});
  const [tz, setTz] = useState<string>(profile.timeZone || browserTimeZone() || "America/New_York");
  const [buffer, setBuffer] = useState<number>(profile.bufferMinutes ?? 15);
  const [notice, setNotice] = useState<number>(profile.minNoticeHours ?? 24);
  const [windowDays, setWindowDays] = useState<number>(bookingWindowFor(profile.bookingWindowDays));
  const [daysOff, setDaysOff] = useState<string[]>(profile.daysOff || []);
  const [newOff, setNewOff] = useState("");
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  // Changes that aren't saved are kept, and leaving asks first.
  const now = { hours, tz, buffer, notice, windowDays, daysOff, newOff };
  const [saved, setSaved] = useState(() => JSON.stringify(now));
  const { confirm, dialog } = useConfirm();
  useUnsavedForm(`call-hours-${profile.id}`, now, (v) => { setHours(v.hours); setTz(v.tz); setBuffer(v.buffer); setNotice(v.notice); setWindowDays(v.windowDays); setDaysOff(v.daysOff); setNewOff(v.newOff); }, JSON.stringify(now) !== saved, confirm);
  // Today in the schedule's zone (days off are days there), not in UTC.
  const today = dayInZone(new Date(), tz);

  const setDay = (d: number, windows: [string, string][]) =>
    setHours((h) => {
      const next = { ...h };
      if (windows.length) next[String(d)] = windows;
      else delete next[String(d)];
      return next;
    });

  async function save() {
    setSaving(true);
    setMsg(null);
    const res = await fetch("/api/profile/schedule", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ weeklyHours: hours, timeZone: tz, bufferMinutes: buffer, minNoticeHours: notice, bookingWindowDays: windowDays, daysOff }),
    }).catch(() => Response.error());
    const d = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) return setMsg({ ok: false, text: d.error || "Couldn't save" });
    setSaved(JSON.stringify({ ...now, newOff: "" }));
    setMsg({ ok: true, text: d.hasAvailability ? "Saved. Students can now book calls in these hours." : "Saved. Add at least one block of hours so students can book calls." });
    onSaved?.();
  }

  return (
    <SettingsSection
      id="call-hours"
      title="Call Hours"
      description="When students can book calls with you: free 15-minute intro calls, and calls that use the hours in their packages. Every call happens in a private MentorsMD video room."
    >
      {dialog}
      <div className="stack-sm">
        <div className="alert alert-blue small stack-sm" style={{ gap: 4 }}>
          <b>How Booking Works</b>
          <span>Students only see times inside your weekly hours, from your minimum notice ({notice} hours) up to {bookingWindowLabel(windowDays)} ahead, with your break kept free around each call.</span>
          <span>In the last {CANCEL_CUTOFF_HOURS} hours before a call, neither of you can cancel it on the site, and moving it needs a short reason, which is sent to the other person as a message.</span>
          <span>You can always add a call at a time you&apos;ve agreed with a student, from their package page.</span>
        </div>
      </div>

      <div className="stack-sm">
        <span className="field-label">Weekly Hours</span>
        <div>
          {WEEKDAY_NAMES.map((name, d) => {
            const windows = hours[String(d)] || [];
            return (
              <div key={d} className="hours-row">
                <label className="check" style={{ paddingTop: 8 }}>
                  <input type="checkbox" checked={windows.length > 0} onChange={(e) => setDay(d, e.target.checked ? [DEFAULT_WINDOW] : [])} />
                  <b>{name}</b>
                </label>
                <div className="stack-sm">
                  {windows.length === 0 && <span className="text-muted" style={{ paddingTop: 8 }}>Unavailable</span>}
                  {windows.map((w, i) => (
                    <div key={i} className="row-wrap" style={{ gap: 8 }}>
                      <span className="row" style={{ gap: 8, flexWrap: "nowrap", minWidth: 0 }}>
                      <input type="time" step={1800} className="input time-input" style={{ minWidth: 0 }} value={w[0]} aria-label={`${name} from`}
                        onChange={(e) => setDay(d, windows.map((x, j) => (j === i ? [e.target.value, x[1]] : x)) as [string, string][])} />
                      <span className="text-muted">to</span>
                      <input type="time" step={1800} className="input time-input" style={{ minWidth: 0 }} value={w[1]} aria-label={`${name} until`}
                        onChange={(e) => setDay(d, windows.map((x, j) => (j === i ? [x[0], e.target.value] : x)) as [string, string][])} />
                      <button type="button" className="btn btn-ghost btn-sm" style={{ flexShrink: 0, padding: "8px 10px" }} aria-label="Remove these hours" onClick={() => setDay(d, windows.filter((_, j) => j !== i))}>
                        <Icon d={ICONS.x} size={16} />
                      </button>
                      </span>
                      {i === windows.length - 1 && windows.length < 4 && (
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDay(d, [...windows, [w[1] < "22:00" ? w[1] : "09:00", w[1] < "22:00" ? "23:00" : "10:00"]])}>
                          + Add Hours
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="grid-2">
        <div className="field" style={{ marginBottom: 0 }}>
          {/* The one time zone setting for mentors (User.timeZone): these
              hours, call reminders and the times in our emails. */}
          <label className="field-label" htmlFor="avail-tz">Your Time Zone</label>
          <TimeZoneSelect id="avail-tz" value={tz} onChange={setTz} />
          <span className="field-help">Also used for reminders and email times</span>
        </div>
        <div className="field" style={{ marginBottom: 0 }}>
          <label className="field-label" htmlFor="avail-notice">Minimum Notice</label>
          <select id="avail-notice" className="input" value={notice} onChange={(e) => setNotice(Number(e.target.value))} style={{ marginBottom: 0 }}>
            {NOTICE_OPTIONS.map((h) => <option key={h} value={h}>{h} Hours Ahead</option>)}
          </select>
          <span className="field-help">How far ahead students must book (intro calls too). Pick 2 or 4 hours to allow same-day calls.</span>
        </div>
        <div className="field" style={{ marginBottom: 0 }}>
          <label className="field-label" htmlFor="avail-window">Furthest Ahead Students Can Book</label>
          <select id="avail-window" className="input" value={windowDays} onChange={(e) => setWindowDays(Number(e.target.value))} style={{ marginBottom: 0 }}>
            {BOOKING_WINDOW_OPTIONS.map((d) => <option key={d} value={d}>{titleCase(bookingWindowLabel(d))} Ahead</option>)}
          </select>
          <span className="field-help">Students can&apos;t pick a time further out than this (intro calls too). Calls already booked stay booked.</span>
        </div>
        <div className="field" style={{ marginBottom: 0 }}>
          <label className="field-label" htmlFor="avail-buffer">Break Between Calls</label>
          <select id="avail-buffer" className="input" value={buffer} onChange={(e) => setBuffer(Number(e.target.value))} style={{ marginBottom: 0 }}>
            {BUFFER_OPTIONS.map((m) => <option key={m} value={m}>{m === 0 ? "No Break" : `${m} Minutes`}</option>)}
          </select>
          <span className="field-help">Kept free before and after each call, so calls aren&apos;t back to back.</span>
        </div>
      </div>

      <div className="stack-sm">
        <span className="field-label">Days Off</span>
        <span className="text-secondary small">Single days with no calls (a holiday, an exam day). For a longer stretch, use Busy Dates below.</span>
        <div className="row-wrap">
          <input type="date" className="input time-input" min={today} value={newOff} onChange={(e) => setNewOff(e.target.value)} aria-label="Day off" />
          <button type="button" className="btn btn-sm" disabled={!newOff || daysOff.includes(newOff)} onClick={() => { setDaysOff((d) => [...d, newOff].sort()); setNewOff(""); }}>Add Day Off</button>
        </div>
        {daysOff.length > 0 && (
          <div className="row-wrap">
            {daysOff.map((d) => (
              <span key={d} className="badge badge-brand row" style={{ gap: 6 }}>
                {fmtDayLabel(d)}
                <button type="button" className="link-btn" aria-label={`Remove ${d}`} onClick={() => setDaysOff((x) => x.filter((y) => y !== d))}>×</button>
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="settings-save">
        <button className="btn btn-primary" disabled={saving} onClick={save}>{saving ? "Saving…" : "Save Changes"}</button>
      </div>
      {msg && <Alert tone={msg.ok ? "success" : "danger"}>{msg.text}</Alert>}
    </SettingsSection>
  );
}

// ---------- Mentor: busy dates ----------

export function BusyDatesCard() {
  const [list, setList] = useState<any[] | null>(null);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [clashes, setClashes] = useState<{ calls: any[] } | null>(null);
  // Today on this device, not in UTC (only rendered in the browser).
  const today = dayInZone(new Date(), browserTimeZone() || "UTC");

  const [failed, setFailed] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);

  const load = useCallback(() => {
    setFailed(false);
    fetch("/api/profile/busy-dates").then((r) => (r.ok ? r.json() : Promise.reject())).then((d) => setList(d.busyDates || [])).catch(() => setFailed(true));
  }, []);
  useEffect(load, [load]);

  async function add() {
    setSaving(true);
    setMsg(null);
    setClashes(null);
    const res = await fetch("/api/profile/busy-dates", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ startDay: start, endDay: end || start, note }),
    }).catch(() => Response.error());
    const d = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) return setMsg({ ok: false, text: d.error || "Couldn't add those dates" });
    setList(d.busyDates || []);
    setFailed(false);
    setStart("");
    setEnd("");
    setNote("");
    if (d.clashes?.calls?.length) setClashes({ calls: d.clashes.calls });
    else setMsg({ ok: true, text: "Busy dates added." });
  }

  async function remove(id: string) {
    setRemoving(id);
    setMsg(null);
    const res = await fetch("/api/profile/busy-dates", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) }).catch(() => Response.error());
    const d = await res.json().catch(() => ({}));
    setRemoving(null);
    if (!res.ok) return setMsg({ ok: false, text: d.error || "Couldn't remove those dates. Try again." });
    setList(d.busyDates || []);
  }

  return (
    <SettingsSection
      id="busy-dates"
      title="Busy Dates"
      description={<>Exams, rotations, travel? Students can&apos;t book calls on these days. Your note is private: students only see that the times aren&apos;t available. Calls already booked stay booked.</>}
    >
      <div className="grid-2">
        <label className="field" style={{ marginBottom: 0 }}>
          <span className="field-label">From</span>
          <input type="date" className="input" min={today} value={start} onChange={(e) => { setStart(e.target.value); if (!end || end < e.target.value) setEnd(e.target.value); }} />
        </label>
        <label className="field" style={{ marginBottom: 0 }}>
          <span className="field-label">To (Same Day for One Day)</span>
          <input type="date" className="input" min={start || today} value={end} onChange={(e) => setEnd(e.target.value)} />
        </label>
      </div>
      <label className="field" style={{ marginBottom: 0 }}>
        <span className="field-label">Private Note (Optional)</span>
        <input className="input" maxLength={200} placeholder="e.g. Step 1 exam week" value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <button className="btn btn-primary" style={{ alignSelf: "flex-start" }} disabled={!start || saving} onClick={add}>{saving ? "Adding…" : "Add Busy Dates"}</button>
      {msg && <Alert tone={msg.ok ? "success" : "danger"}>{msg.text}</Alert>}
      {clashes && (
        <div role="alert" className="alert alert-warning stack-sm">
          <b>Saved, but you already have calls on these days:</b>
          {clashes.calls.map((c: any, i: number) => (
            <Link key={`c${i}`} href={c.orderId ? `/orders/${c.orderId}` : `/calls/${c.id}`} className="link small">
              Call with {c.studentName}{c.orderId ? "" : " (free intro)"} on {fmtDateTime(c.startTime)}
            </Link>
          ))}
          <span className="small">Those stay booked. Move them from the package or call page (until {CANCEL_CUTOFF_HOURS} hours before), or message the student.</span>
        </div>
      )}
      {failed && <LoadFailed text="Couldn't load your busy dates." onRetry={load} />}
      {list && list.length > 0 && (
        <div style={{ borderTop: "1px solid var(--line)" }}>
          {list.map((b) => (
            <div key={b.id} className="list-row" style={{ flexWrap: "wrap" }}>
              <div className="grow stack-sm" style={{ gap: 2 }}>
                <b style={{ fontSize: 15 }}>{fmtDayLabel(b.startDay)}{b.endDay !== b.startDay ? ` to ${fmtDayLabel(b.endDay)}` : ""}</b>
                {b.note && <span className="text-muted">{b.note}</span>}
              </div>
              <span className="badge badge-warning">No Calls</span>
              <button className="btn btn-sm" disabled={removing === b.id} onClick={() => remove(b.id)}>{removing === b.id ? "Removing…" : "Remove"}</button>
            </div>
          ))}
        </div>
      )}
    </SettingsSection>
  );
}

// ---------- Mentor: block times from their own calendar ----------

// Messages for the ?gcal= flag the Google Calendar callback adds.
const GCAL_FLAGS: Record<string, Msg> = {
  connected: { ok: true, text: "Google Calendar connected. Times you're busy are now hidden from students." },
  denied: { ok: false, text: "Google Calendar wasn't connected, because permission wasn't given. You can try again any time." },
  "no-permission": { ok: false, text: "Google didn't share your busy times. Try again and leave the calendar box ticked on Google's screen." },
  expired: { ok: false, text: "That took too long, or started in another window. Please click Connect Google Calendar again." },
  "mentors-only": { ok: false, text: "Only mentor accounts can connect a calendar." },
  "not-set-up": { ok: false, text: "Connecting Google Calendar isn't switched on yet. Please paste a calendar link instead for now." },
  error: { ok: false, text: "Couldn't connect Google Calendar. Please try again." },
};

const shortTime = (d: string | Date) => fmtDateTime(d);

export function ExternalCalendarCard({ profile, onChanged }: { profile: any; onChanged?: () => void }) {
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const connected = profile.externalCal;
  // Stays open once a link has been connected, so disconnecting doesn't fold it away mid-task.
  const [everConnected, setEverConnected] = useState(!!connected);
  useEffect(() => { if (connected) setEverConnected(true); }, [connected]);
  const google = profile.googleCal as { email: string | null; connectedAt: string } | null;
  const { confirm, dialog } = useConfirm();

  // Coming back from Google: show the result once, then tidy the address.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const flag = params.get("gcal");
    if (!flag) return;
    setMsg(GCAL_FLAGS[flag] || GCAL_FLAGS.error);
    params.delete("gcal");
    const qs = params.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${qs ? `?${qs}` : ""}#calendar`);
    document.getElementById("calendar")?.scrollIntoView();
  }, []);

  async function call(method: "POST" | "DELETE", body?: any, okText?: string) {
    setBusy(true);
    setMsg(null);
    const res = await fetch("/api/profile/external-calendar", {
      method,
      headers: { "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    }).catch(() => Response.error());
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) setMsg({ ok: false, text: d.error || "Couldn't read that calendar" });
    else {
      setMsg({ ok: true, text: okText || `Connected. ${d.busyCount} busy time${d.busyCount === 1 ? "" : "s"} found in the next 60 days.` });
      setUrl("");
    }
    onChanged?.();
  }

  async function disconnectGoogle() {
    if (!(await confirm({ title: "Disconnect Google Calendar?", body: "Your busy times will no longer be hidden from students.", confirmLabel: "Disconnect", danger: true }))) return;
    setBusy(true);
    setMsg(null);
    const res = await fetch("/api/calendar/google/disconnect", { method: "POST" }).catch(() => Response.error());
    setBusy(false);
    setMsg(res.ok ? { ok: true, text: "Google Calendar disconnected." } : { ok: false, text: "Couldn't disconnect. Please try again." });
    onChanged?.();
  }

  return (
    <div className="card card-tint stack" style={{ padding: 20 }}>
      {dialog}
      <div className="between" style={{ flexWrap: "wrap", gap: 8 }}>
        <b className="card-title row"><Icon d={ICONS.calendar} size={18} /> Block Busy Times from Your Own Calendar</b>
        {google || connected ? <span className="badge badge-success">Connected</span> : <span className="badge">Not Connected</span>}
      </div>
      <span className="text-secondary small">
        We&apos;ll hide times you&apos;re busy from the slot picker (checked every 15 minutes). We only see when you&apos;re busy; event names aren&apos;t seen or stored, and nothing is added to your calendar.
      </span>

      {google ? (
        <div className="stack-sm small">
          <span className="row-wrap" style={{ gap: 6 }}>
            <span>Connected as <b>{google.email || "your Google account"}</b> ·</span>
            <button className="link-btn" style={{ color: "var(--danger)" }} disabled={busy} onClick={disconnectGoogle}>Disconnect</button>
          </span>
          <span className="text-secondary">{profile.externalBusyFetchedAt ? `Last synced ${shortTime(profile.externalBusyFetchedAt)}.` : "Not synced yet."}</span>
          <div className="row-wrap">
            <button className="btn btn-sm" disabled={busy} onClick={() => call("POST", { refresh: true }, "Synced.")}>Sync Now</button>
            {profile.externalCalError && <a className="btn btn-sm" href="/api/calendar/google/start">Reconnect Google Calendar</a>}
          </div>
        </div>
      ) : GOOGLE_CONNECT_ON ? (
        <div>
          <a className="btn btn-primary" href="/api/calendar/google/start">Connect Google Calendar</a>
        </div>
      ) : null}
      {profile.externalCalError && (google || connected) && <span className="alert alert-warning small">Last check failed: {profile.externalCalError}</span>}

      <Collapsible
        variant="inline"
        defaultOpen={everConnected || (!GOOGLE_CONNECT_ON && !google)}
        title={GOOGLE_CONNECT_ON || google ? "Using Apple or Outlook? Paste a Calendar Link Instead" : "Paste Your Calendar Link (Google, Apple or Outlook)"}
      >
          <span className="text-secondary small">
            Paste your calendar&apos;s secret address.{google ? " Busy times from it are added to the ones from Google Calendar." : ""}
          </span>
          <ol className="text-secondary small" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.7 }}>
            <li><b>iCloud</b>: in the Calendar app, share the calendar as a <i>Public Calendar</i> and copy the link (it starts with webcal://).</li>
            <li><b>Outlook</b>: Settings → Calendar → Shared calendars → Publish a calendar → copy the ICS link.</li>
            <li><b>Google Calendar</b> (on a computer): Settings → click your calendar on the left → Integrate calendar → copy <i>Secret address in iCal format</i>.</li>
          </ol>
          <span className="text-muted small">Keep this address private, like a password. You can disconnect it here at any time.</span>
          {connected && (
            <div className="stack-sm small">
              <span>Reading from <b>{connected.host}</b>{profile.externalBusyFetchedAt ? `, last checked ${shortTime(profile.externalBusyFetchedAt)}` : ""}.</span>
              <div className="row-wrap">
                <button className="btn btn-sm" disabled={busy} onClick={() => call("POST", { refresh: true })}>Check Now</button>
                <button className="btn btn-ghost btn-sm" style={{ color: "var(--danger)" }} disabled={busy}
                  onClick={async () => (await confirm({ title: "Disconnect This Calendar Link?", body: "Times from it will no longer be hidden from students.", confirmLabel: "Disconnect", danger: true })) && call("DELETE", undefined, "Disconnected.")}>
                  Disconnect
                </button>
              </div>
            </div>
          )}
          <div className="row">
            <input className="input grow" style={{ marginBottom: 0 }} placeholder={connected ? "Paste a new secret address to replace it" : "webcal://… or https://…"} value={url} onChange={(e) => setUrl(e.target.value)} aria-label="Secret calendar address" />
            <button className="btn btn-primary btn-sm" disabled={!url.trim() || busy} onClick={() => call("POST", { url })}>{busy ? "Checking…" : "Connect"}</button>
          </div>
      </Collapsible>
      {msg && <Alert tone={msg.ok ? "success" : "danger"}>{msg.text}</Alert>}
    </div>
  );
}
