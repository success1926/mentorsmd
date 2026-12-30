"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { LoadFailed } from "@/components/LoadFailed";
import { useSession } from "next-auth/react";
import { MentorAgreement } from "@/components/MentorAgreement";
import { PreviewProfileButton, notifyProfileChanged } from "@/components/MentorShell";
import { ImageFocusEditor } from "@/components/ImageFocusEditor";
import { OfferGuideButton } from "@/components/OfferGuide";
import { Alert, Icon, ICONS, LoadingBlock, PageHeader, SaveStatus } from "@/components/ui";
import { useConfirm } from "@/components/ConfirmDialog";
import { PLATFORM_FEE_PERCENT, mentorShare } from "@/lib/fee";
import { focusPosition, stripFocus } from "@/lib/imageFocus";
import { useUnsavedForm } from "@/lib/hooks/useUnsavedForm";
import { previewHref } from "@/lib/mentorNav";
import {
  BUNDLE_HOURS,
  FORMATS,
  GIG_DESCRIPTION_MIN_WORDS,
  MAX_BUNDLES,
  MAX_SPECIALIZED,
  PACKAGE_MAX_MINUTES,
  PACKAGE_MIN_MINUTES,
  RATE_MAX_CENTS,
  RATE_MIN_CENTS,
  RATE_RULE,
  SERVICES,
  SERVICE_OTHER_MAX,
  countWords,
  labelFor,
  money,
  serviceLabel,
} from "@/lib/options";
import { hoursLabel, offerRate, parseRateDollars, priceFor, priceMath } from "@/lib/pricing";

// Rate & offers (docs/redesign-2026-10.md section 3): the mentor's hourly
// rate, the Hourly offer (on/off, what it's for), hour bundles and
// specialized packages. Prices are never typed in: they're hours x rate.
// Changing a rate never changes what an existing order paid.

// Ready-made starting points (Nov 30 2026). Clicking one fills in the form;
// the mentor changes anything before saving. Hour packs get a small
// discount for buying more up front, like Varun's (2 h at -4%, 5 h at -7%).
const BUNDLE_SUGGESTIONS = [
  { hours: 2, off: 0.04 },
  { hours: 5, off: 0.07 },
  { hours: 10, off: 0.1 },
];
const suggestedRate = (rate: number, off: number) => Math.max(RATE_MIN_CENTS / 100, Math.round((rate / 100) * (1 - off)));

const PACKAGE_SUGGESTIONS: { title: string; hours: string; format: string; service: string; description: string }[] = [
  {
    title: "Personal Statement, Start to Finish",
    hours: "5",
    format: "WRITTEN_CALL",
    service: "PERSONAL_STATEMENT",
    description: "We start with a brainstorming call to find your story, then work through outlines and drafts together. I give written comments on each draft and we meet when it helps, until you have a final personal statement you're proud of. Send me your activities list and any drafts you already have.",
  },
  {
    title: "Secondary Essays Package",
    hours: "8",
    format: "WRITTEN_CALL",
    service: "SECONDARIES",
    description: "Help with your secondary essays across your school list. We plan which past prompts to pre-write, reuse essays where it makes sense, and I review each draft with written comments so every school gets a specific, polished answer. Hours are used at your pace through the summer.",
  },
  {
    title: "Interview Prep with Mock Interviews",
    hours: "3",
    format: "LIVE",
    service: "MMI",
    description: "Mock interviews on video in the format your schools use (MMI or traditional), each followed by honest feedback on your answers, structure and delivery. We cover common questions, ethics scenarios and why this school, so you walk in prepared and calm on interview day.",
  },
  {
    title: "Complete Application Package",
    hours: "10",
    format: "WRITTEN_CALL",
    service: "",
    description: "Support across the whole application: school list strategy, personal statement, activities and most meaningful experiences, and a final review before you submit. We plan the timeline together on our first call and use the hours wherever you need them most this cycle.",
  },
];

type Offers = { hourlyRateCents: number | null; hourly: any | null; bundles: any[]; packages: any[] };


function Seg({ options, value, onChange, label }: { options: { value: string; label: string }[]; value: string; onChange: (v: string) => void; label: string }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button type="button" key={o.value} className="seg-opt" aria-pressed={value === o.value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

// "" -> null (use the hourly rate); otherwise the cents, or "bad".
function ownRate(text: string): number | null | "bad" {
  if (!text.trim()) return null;
  return parseRateDollars(text) ?? "bad";
}

async function send(url: string, method: string, body?: any) {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined }).catch(() => Response.error());
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, data };
}

export default function RateAndOffersPage() {
  const { data: session } = useSession();
  const isSeller = (session?.user as any)?.role === "SELLER";
  const [offers, setOffers] = useState<Offers | null>(null);
  const [payoutsReady, setPayoutsReady] = useState<boolean | null>(null);
  // After an offer is added or changed: "See it on your profile".
  const [savedOffer, setSavedOffer] = useState(false);
  const mentorId: string | undefined = (session?.user as any)?.id;

  const [failed, setFailed] = useState(false);

  function load() {
    setFailed(false);
    fetch("/api/offers")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => setOffers({ hourlyRateCents: d.hourlyRateCents ?? null, hourly: d.hourly ?? null, bundles: d.bundles || [], packages: d.packages || [] }))
      .catch(() => setFailed(true));
  }

  useEffect(() => {
    if (!isSeller) return;
    load();
    fetch("/api/stripe/status").then((r) => (r.ok ? r.json() : Promise.reject())).then((d) => setPayoutsReady(!!d.connected)).catch(() => {});
  }, [isSeller]);

  if (session && !isSeller) return <div className="page-mid"><div className="alert">Rates and offers are for mentor accounts.</div></div>;
  if (!offers && failed) return <div className="page-mid"><LoadFailed text="Couldn't load your rates and packages." onRetry={load} /></div>;
  if (!offers) return <div className="page-mid"><LoadingBlock lines={3} cards={3} /></div>;

  const rate = offers.hourlyRateCents;
  const offerSaved = () => {
    load();
    setSavedOffer(true);
  };

  return (
    <div className="page-mid stack-lg">
      <PageHeader
        title="Rates &amp; Packages"
        lede="Set one hourly rate. Every price on your profile is hours × rate, so students always see the math. There are no due dates: students use their hours for calls on your calendar and for written work."
        actions={<PreviewProfileButton mentorId={mentorId} />}
      />

      {failed && <LoadFailed text="Couldn't refresh your rates and packages, so this page may be out of date." onRetry={load} />}

      <div className="card card-tint between" style={{ flexWrap: "wrap", gap: 12, padding: 18 }}>
        <span className="stack-sm grow" style={{ gap: 2, flexBasis: 260 }}>
          <b>Not Sure How to Structure Your Offers?</b>
          <span className="text-secondary small">See example packages, when hourly work fits, and freelancing notes.</span>
        </span>
        <OfferGuideButton rateCents={rate} className="btn btn-sm btn-primary">Open the Guide</OfferGuideButton>
      </div>

      {payoutsReady === false && (
        <div className="alert alert-warning row-wrap">
          <Icon d={ICONS.alert} />
          <span className="grow" style={{ flexBasis: 220 }}>
            <b>Connect payouts before students can buy from you.</b> Checkout is blocked until your bank account is connected.
          </span>
          <Link href="/dashboard/payouts" className="btn btn-sm">Connect Payouts</Link>
        </div>
      )}

      <OffersRule offers={offers} />

      <RateCard
        rate={rate}
        onSaved={() => {
          load();
          // The rate is a profile step: update the sidebar's progress now.
          notifyProfileChanged();
        }}
      />
      {rate ? (
        <>
          <HourlyCard rate={rate} hourly={offers.hourly} onSaved={offerSaved} />
          <BundlesCard rate={rate} bundles={offers.bundles} onSaved={offerSaved} />
          <PackagesCard rate={rate} packages={offers.packages} onSaved={offerSaved} />
        </>
      ) : (
        <div className="empty">Set your hourly rate first. Then add at least one hour pack and one bigger package.</div>
      )}

      {savedOffer && mentorId && (
        <div role="status" className="alert alert-success row-wrap" style={{ position: "sticky", bottom: 16, justifyContent: "space-between", boxShadow: "var(--shadow-sm)" }}>
          <span>Saved. Students see your offers on your profile once it&apos;s live.</span>
          <span className="row" style={{ gap: 8 }}>
            <Link href={previewHref(mentorId)} className="btn btn-sm">See It on Your Profile</Link>
            <button type="button" className="btn btn-ghost btn-sm" aria-label="Close" onClick={() => setSavedOffer(false)}>×</button>
          </span>
        </div>
      )}
    </div>
  );
}

// ---------------- The offers rule ----------------

// Every mentor: single hours switched on, plus at least 2 packages (at
// least one hour pack and one bigger package), like Varun's profile.
function OffersRule({ offers }: { offers: Offers }) {
  const hourlyOn = offers.hourlyRateCents ? (offers.hourly ? !!offers.hourly.active : true) : false;
  const steps = [
    { done: !!offers.hourlyRateCents && hourlyOn, label: "Single Hours Switched On" },
    { done: offers.bundles.length >= 1, label: "At Least 1 Hour Pack" },
    { done: offers.packages.length >= 1, label: "At Least 1 Bigger Package" },
  ];
  const allDone = steps.every((x) => x.done) && offers.bundles.length + offers.packages.length >= 2;
  return (
    <div className={`alert ${allDone ? "alert-success" : "alert-warning"} stack-sm`} id="packages">
      <b>{allDone ? "Your offers are all set." : "Every mentor offers single hours plus at least 2 packages."}</b>
      {!allDone && <span className="small">You choose what goes in them. Use the suggestions below to start, then change anything.</span>}
      <span className="row-wrap small" style={{ gap: 14 }}>
        {steps.map((x) => (
          <span key={x.label} className="row" style={{ gap: 6 }}>
            <span aria-hidden="true">{x.done ? "✓" : "○"}</span>
            {x.label}
          </span>
        ))}
      </span>
    </div>
  );
}

// ---------------- Hourly rate ----------------

function RateCard({ rate, onSaved }: { rate: number | null; onSaved: () => void }) {
  const [text, setText] = useState(rate ? String(rate / 100) : "");
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [savedText, setSavedText] = useState(text);
  const { confirm, dialog } = useConfirm();
  useUnsavedForm("rate", text, setText, text.trim() !== savedText.trim(), confirm);
  const cents = parseRateDollars(text);
  const bad = !!text.trim() && cents === null;

  async function save() {
    if (cents === null) return setMsg({ ok: false, text: RATE_RULE });
    setSaving(true);
    setMsg(null);
    const { ok, data } = await send("/api/offers", "PATCH", { rate: cents / 100 });
    setSaving(false);
    setMsg(ok ? { ok: true, text: "Saved. Prices that use your hourly rate are updated; existing orders keep what they paid." } : { ok: false, text: data.error || "Couldn't save" });
    if (ok) {
      setSavedText(text);
      onSaved();
    }
  }

  return (
    <section id="rate" className="card stack" style={{ scrollMarginTop: 100 }}>
      {dialog}
      <div className="stack-sm">
        <h2 className="block-title">Your Hourly Rate</h2>
        <span className="text-secondary">One rate for your time, in whole dollars, at least {money(RATE_MIN_CENTS)} and up to {money(RATE_MAX_CENTS)} an hour. You earn {100 - PLATFORM_FEE_PERCENT}% of every hour; MentorsMD keeps {PLATFORM_FEE_PERCENT}%.</span>
      </div>
      <div className="row-wrap" style={{ alignItems: "flex-end" }}>
        <label className="field" style={{ marginBottom: 0, width: 200 }}>
          <span className="field-label">Rate per Hour (USD)</span>
          <input className={`input ${bad ? "input-error" : ""}`} type="number" inputMode="numeric" min={RATE_MIN_CENTS / 100} max={RATE_MAX_CENTS / 100} step={1} value={text} onChange={(e) => setText(e.target.value)} placeholder="80" aria-invalid={bad} />
        </label>
        <button className="btn btn-primary" disabled={saving || cents === null || cents === rate} onClick={save}>{saving ? "Saving…" : "Save Changes"}</button>
      </div>
      <span className="field-help" style={{ color: bad ? "var(--danger)" : undefined }}>
        {bad ? RATE_RULE : cents ? `Students pay ${money(cents)} for 1 hour and ${money(priceFor(180, cents))} for 3 hours. You earn ${money(mentorShare(cents))} an hour.` : "Changing your rate later never changes what an existing order paid."}
      </span>
      {msg && <Alert tone={msg.ok ? "success" : "danger"}>{msg.text}</Alert>}
    </section>
  );
}

// ---------------- Hourly offer ----------------

function HourlyCard({ rate, hourly, onSaved }: { rate: number; hourly: any | null; onSaved: () => void }) {
  const on = hourly ? !!hourly.active : true;
  const [format, setFormat] = useState<string>(hourly?.format || "WRITTEN_CALL");
  const [save_, setSave] = useState<{ state: "idle" | "saving" | "saved" | "error"; error?: string }>({ state: "idle" });
  const busy = save_.state === "saving";

  // The switch and the format save as soon as they change.
  async function save(patch: { active?: boolean; format?: string }) {
    setSave({ state: "saving" });
    const { ok, data } = await send("/api/offers", "PATCH", { hourly: patch });
    setSave(ok ? { state: "saved" } : { state: "error", error: data.error || "Couldn't save" });
    if (ok) onSaved();
    return ok;
  }

  return (
    <section className="card stack">
      <div className="between" style={{ alignItems: "flex-start", gap: 16 }}>
        <div className="stack-sm grow" style={{ minWidth: 0 }}>
          <h2 className="block-title">Hourly</h2>
          <span className="text-secondary">1 hour at your hourly rate ({money(rate)}). Students can buy one hour at a time and add more later.</span>
          <OfferGuideButton rateCents={rate} tab="hourly" className="btn-link small">When Hourly Fits</OfferGuideButton>
        </div>
        <span className="row" style={{ gap: 10, flexShrink: 0 }}>
          <SaveStatus state={save_.state} error={save_.error} />
          <label className="switch" title={on ? "On" : "Off"}>
            <input type="checkbox" checked={on} disabled={busy} aria-label="Offer single hours" onChange={() => save({ active: !on })} />
            <span />
          </label>
        </span>
      </div>
      {on && (
        <div className="field" style={{ marginBottom: 0 }}>
          <span className="field-label">Students Can Use It For</span>
          <Seg label="Hourly Format" options={FORMATS} value={format} onChange={async (v) => { const before = format; setFormat(v); if (!(await save({ format: v }))) setFormat(before); }} />
        </div>
      )}
      {!on && <span className="text-muted">Off: students can still book a free intro call, buy your bundles and packages, and pay per call.</span>}
    </section>
  );
}

// ---------------- Hour bundles ----------------

function BundlesCard({ rate, bundles, onSaved }: { rate: number; bundles: any[]; onSaved: () => void }) {
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [preset, setPreset] = useState<{ hours: number; rate: string } | undefined>();
  const { confirm, dialog } = useConfirm();

  async function remove(b: any) {
    const ok = await confirm({
      title: `Remove the ${hoursLabel(b.minutes)} Bundle?`,
      body: "Existing orders aren't affected.",
      confirmLabel: "Remove",
      danger: true,
      run: async () => {
        const r = await send(`/api/gigs/${b.id}`, "DELETE");
        if (!r.ok) return r.data.error || "Couldn't remove it";
      },
    });
    if (ok) onSaved();
  }

  return (
    <section className="card stack">
      {dialog}
      <div className="between" style={{ alignItems: "flex-start", flexWrap: "wrap" }}>
        <div className="stack-sm">
          <h2 className="block-title">Hour Packs</h2>
          <span className="text-secondary">A block of hours bought up front, e.g. 3, 5 or 10. Each bundle can have its own per-hour rate (for example a small discount for 10 hours). Price = hours × rate.</span>
          <OfferGuideButton rateCents={rate} tab="hourly" className="btn-link small">When a Bundle Fits</OfferGuideButton>
        </div>
        {editing === null && bundles.length < MAX_BUNDLES && <button className="btn btn-soft btn-sm" onClick={() => { setPreset(undefined); setEditing("new"); }}>+ Add an Hour Pack</button>}
      </div>
      {bundles.length === 0 && editing !== "new" && <span className="text-muted">No hour packs yet.</span>}
      {editing === null && bundles.length < MAX_BUNDLES && (
        <Suggestions
          items={BUNDLE_SUGGESTIONS.filter((x) => !bundles.some((b) => b.minutes === x.hours * 60)).map((x) => ({
            key: String(x.hours),
            label: `${x.hours} Hours at ${money(suggestedRate(rate, x.off) * 100)}/hr`,
            pick: () => { setPreset({ hours: x.hours, rate: String(suggestedRate(rate, x.off)) }); setEditing("new"); },
          }))}
        />
      )}
      {editing === "new" && <BundleForm rate={rate} preset={preset} taken={bundles.map((b) => b.minutes / 60)} onCancel={() => { setEditing(null); setPreset(undefined); }} onSaved={() => { setEditing(null); setPreset(undefined); onSaved(); }} />}
      {bundles.map((b) =>
        editing === b.id ? (
          <BundleForm key={b.id} rate={rate} bundle={b} taken={bundles.filter((x) => x.id !== b.id).map((x) => x.minutes / 60)} onCancel={() => setEditing(null)} onSaved={() => { setEditing(null); onSaved(); }} />
        ) : (
          <div key={b.id} className="pkg-line">
            <span className="stack-sm grow" style={{ gap: 2, minWidth: 0 }}>
              <b>{hoursLabel(b.minutes)}</b>
              <span className="text-muted">{priceMath(b.minutes, offerRate(b, rate)!)}{b.rateCents ? " (own rate)" : ""}</span>
            </span>
            <span className="row" style={{ gap: 6, flexShrink: 0 }}>
              <button className="btn btn-sm" disabled={editing !== null} title={editing !== null ? "Save or cancel the open form first" : undefined} onClick={() => setEditing(b.id)}>Edit</button>
              <button className="btn btn-sm btn-danger" onClick={() => remove(b)}>Remove</button>
            </span>
          </div>
        )
      )}
    </section>
  );
}

function BundleForm({ rate, bundle, preset, taken, onCancel, onSaved }: { rate: number; bundle?: any; preset?: { hours: number; rate: string }; taken: number[]; onCancel: () => void; onSaved: () => void }) {
  const [hours, setHours] = useState<number>(bundle ? bundle.minutes / 60 : preset?.hours ?? (BUNDLE_HOURS.find((h) => !taken.includes(h)) || 3));
  const [rateText, setRateText] = useState(bundle?.rateCents ? String(bundle.rateCents / 100) : preset?.rate ?? "");
  const [agreed, setAgreed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const typed = JSON.stringify({ hours, rateText });
  const [start] = useState(typed);
  const { confirm, dialog } = useConfirm();
  const forget = useUnsavedForm(`bundle-${bundle?.id ?? `new-${preset?.hours ?? ""}`}`, { hours, rateText }, (v) => { setHours(v.hours); setRateText(v.rateText); }, typed !== start, confirm);
  const own = ownRate(rateText);
  const effective = own === "bad" || own === null ? rate : own;

  async function save() {
    if (own === "bad") return setError(RATE_RULE);
    if (taken.includes(hours)) return setError("You already have a bundle with that many hours.");
    if (!agreed) return setError("Please tick the box to accept the mentor agreement.");
    setSaving(true);
    setError("");
    const body = { kind: "BUNDLE", hours, rate: rateText.trim(), agreement: agreed };
    const { ok, data } = await send(bundle ? `/api/gigs/${bundle.id}` : "/api/gigs", bundle ? "PATCH" : "POST", body);
    setSaving(false);
    if (!ok) return setError(data.error || "Couldn't save the bundle");
    forget();
    onSaved();
  }

  return (
    <div className="card stack" style={{ borderColor: "var(--tint-2)", boxShadow: "var(--shadow-sm)" }}>
      {dialog}
      <b className="card-title">{bundle ? "Edit Bundle" : "New Hour Bundle"}</b>
      <div className="field" style={{ marginBottom: 0 }}>
        <span className="field-label">Hours</span>
        <Seg label="Hours in the Bundle" options={BUNDLE_HOURS.map((h) => ({ value: String(h), label: `${h} Hours` }))} value={String(hours)} onChange={(v) => setHours(Number(v))} />
      </div>
      <label className="field" style={{ marginBottom: 0, maxWidth: 280 }}>
        <span className="field-label">Own Per-Hour Rate (Optional)</span>
        <input className={`input ${own === "bad" ? "input-error" : ""}`} type="number" min={RATE_MIN_CENTS / 100} max={RATE_MAX_CENTS / 100} step={1} value={rateText} onChange={(e) => setRateText(e.target.value)} placeholder={`${rate / 100} (your hourly rate)`} />
        <span className="field-help" style={{ color: own === "bad" ? "var(--danger)" : undefined }}>{own === "bad" ? RATE_RULE : "Leave empty to use your hourly rate."}</span>
      </label>
      <div className="alert alert-blue"><b>Price:</b> {priceMath(hours * 60, effective)}</div>
      <MentorAgreement checked={agreed} onChange={(v) => { setAgreed(v); if (v) setError(""); }} compact />
      {error && <div role="alert" className="alert alert-danger">{error}</div>}
      <div className="row">
        <button className="btn btn-primary" disabled={saving} onClick={save}>{saving ? "Saving…" : bundle ? "Save Bundle" : "Add Bundle"}</button>
        <button className="btn btn-ghost" onClick={() => { forget(); onCancel(); }}>Cancel</button>
      </div>
    </div>
  );
}

// Suggested starting points: clicking one opens the form filled in.
function Suggestions({ items }: { items: { key: string; label: string; pick: () => void }[] }) {
  if (!items.length) return null;
  return (
    <div className="row-wrap" style={{ gap: 8, alignItems: "center" }}>
      <span className="text-muted small">Suggestions:</span>
      {items.map((x) => (
        <button key={x.key} type="button" className="btn btn-soft btn-sm" onClick={x.pick}>+ {x.label}</button>
      ))}
    </div>
  );
}

// ---------------- Bigger (specialized) packages ----------------

type PkgForm = { title: string; description: string; hours: string; format: string; service: string; serviceOther: string; rate: string; coverUrl: string };
const EMPTY_PKG: PkgForm = { title: "", description: "", hours: "3", format: "", service: "", serviceOther: "", rate: "", coverUrl: "" };

function PackagesCard({ rate, packages, onSaved }: { rate: number; packages: any[]; onSaved: () => void }) {
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [preset, setPreset] = useState<PkgForm>(EMPTY_PKG);
  const { confirm, dialog } = useConfirm();

  async function remove(g: any) {
    const ok = await confirm({
      title: `Remove "${g.title}"?`,
      body: "It disappears from your profile. Existing orders aren't affected.",
      confirmLabel: "Remove",
      danger: true,
      run: async () => {
        const r = await send(`/api/gigs/${g.id}`, "DELETE");
        if (!r.ok) return r.data.error || "Couldn't remove the package";
      },
    });
    if (ok) onSaved();
  }

  return (
    <section className="card stack">
      {dialog}
      <div className="between" style={{ alignItems: "flex-start", flexWrap: "wrap" }}>
        <div className="stack-sm">
          <h2 className="block-title">Bigger Packages</h2>
          <span className="text-secondary">A titled package with what&apos;s included and your estimate of the hours it takes. If it takes longer, the student adds hours. Price = estimated hours × rate.</span>
          <OfferGuideButton rateCents={rate} tab="packages" className="btn-link small">See Example Packages</OfferGuideButton>
        </div>
        {editing === null && packages.length < MAX_SPECIALIZED && <button className="btn btn-soft btn-sm" onClick={() => { setPreset(EMPTY_PKG); setEditing("new"); }}>+ Add a Package</button>}
      </div>
      {packages.length === 0 && editing !== "new" && <span className="text-muted">No bigger packages yet.</span>}
      {editing === null && packages.length < MAX_SPECIALIZED && (
        <Suggestions
          items={PACKAGE_SUGGESTIONS.filter((x) => !packages.some((g) => g.title === x.title)).map((x) => ({
            key: x.title,
            label: `${x.title} (${x.hours} h)`,
            pick: () => { setPreset({ ...EMPTY_PKG, ...x }); setEditing("new"); },
          }))}
        />
      )}
      {editing === "new" && <PackageForm rate={rate} initial={preset} onCancel={() => setEditing(null)} onSaved={() => { setEditing(null); onSaved(); }} />}
      {packages.map((g) =>
        editing === g.id ? (
          <PackageForm
            key={g.id}
            rate={rate}
            gigId={g.id}
            initial={{
              title: g.title,
              description: g.description,
              hours: String((g.minutes || 60) / 60),
              format: g.format || "",
              service: g.service || "",
              serviceOther: g.serviceOther || "",
              rate: g.rateCents ? String(g.rateCents / 100) : "",
              coverUrl: g.coverUrl || "",
            }}
            onCancel={() => setEditing(null)}
            onSaved={() => { setEditing(null); onSaved(); }}
          />
        ) : (
          <div key={g.id} className="pkg-card" style={{ padding: 0, overflow: "hidden" }}>
            {g.coverUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={stripFocus(g.coverUrl)} alt="" style={{ width: "100%", height: 120, objectFit: "cover", objectPosition: focusPosition(g.coverUrl) }} />
            )}
            <div className="stack-sm" style={{ padding: "16px 20px 20px" }}>
              <div className="between" style={{ alignItems: "flex-start" }}>
                <b className="card-title grow" style={{ minWidth: 0 }}>{g.title}</b>
                <span className="display nowrap" style={{ fontSize: 24 }}>{money(g.price)}</span>
              </div>
              <div className="pkg-meta">
                <span className="badge badge-blue">{labelFor(FORMATS, g.format)}</span>
                <span className="badge">About {hoursLabel(g.minutes)}</span>
                {g.service && <span className="badge badge-brand">{serviceLabel(g.service, g.serviceOther)}</span>}
              </div>
              <span className="text-muted small">{priceMath(g.minutes, offerRate(g, rate)!)}{g.rateCents ? " (own rate)" : ""}</span>
              <p className="text-secondary" style={{ whiteSpace: "pre-wrap", display: "-webkit-box", WebkitLineClamp: 3, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{g.description}</p>
              <div className="row-wrap">
                <button className="btn btn-sm" disabled={editing !== null} title={editing !== null ? "Save or cancel the open form first" : undefined} onClick={() => setEditing(g.id)}>Edit</button>
                <button className="btn btn-sm btn-danger" onClick={() => remove(g)}>Remove</button>
                <Link href={`/mentors/${g.sellerId}?package=${g.id}`} className="link small nowrap" style={{ marginLeft: "auto" }}>View on Profile</Link>
              </div>
            </div>
          </div>
        )
      )}
    </section>
  );
}

function PackageForm({ rate, initial, gigId, onCancel, onSaved }: { rate: number; initial: PkgForm; gigId?: string; onCancel: () => void; onSaved: () => void }) {
  const [f, setF] = useState<PkgForm>(initial);
  const [agreed, setAgreed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const set = (patch: Partial<PkgForm>) => setF((prev) => ({ ...prev, ...patch }));
  const [start] = useState(() => JSON.stringify(initial));
  const { confirm, dialog } = useConfirm();
  const forget = useUnsavedForm(`package-${gigId ?? `new-${initial.title}`}`, f, setF, JSON.stringify(f) !== start, confirm);
  const words = countWords(f.description);
  const minutes = Math.round(Number(f.hours) * 60);
  const hoursOk = Number.isFinite(minutes) && minutes % 30 === 0 && minutes >= PACKAGE_MIN_MINUTES && minutes <= PACKAGE_MAX_MINUTES;
  const own = ownRate(f.rate);
  const effective = own === "bad" || own === null ? rate : own;

  const todo = [
    !f.title.trim() && "Title",
    words < GIG_DESCRIPTION_MIN_WORDS && "What's included",
    !hoursOk && "Estimated hours",
    !f.format && "Format",
    own === "bad" && "Rate",
    f.service === "OTHER" && f.serviceOther.trim().length < 3 && "Topic name",
  ].filter(Boolean) as string[];

  async function save() {
    if (todo.length) return setError(`Fill in: ${todo.join(", ")}.`);
    if (!agreed) return setError("Please tick the box to accept the mentor agreement.");
    setSaving(true);
    setError("");
    const body = {
      kind: "SPECIALIZED",
      title: f.title,
      description: f.description,
      hours: minutes / 60,
      format: f.format,
      service: f.service || null,
      serviceOther: f.service === "OTHER" ? f.serviceOther.trim() : null,
      rate: f.rate.trim(),
      coverUrl: f.coverUrl || null,
      agreement: agreed,
    };
    const { ok, data } = await send(gigId ? `/api/gigs/${gigId}` : "/api/gigs", gigId ? "PATCH" : "POST", body);
    setSaving(false);
    if (!ok) return setError(data.error || "Couldn't save the package");
    forget();
    onSaved();
  }

  return (
    <div className="card stack" style={{ borderColor: "var(--tint-2)", boxShadow: "var(--shadow-sm)" }}>
      {dialog}
      <b className="card-title">{gigId ? "Edit Package" : "New Package"}</b>
      <label className="field" style={{ marginBottom: 0 }}>
        <span className="field-label">Title<span className="req" aria-hidden="true"> *</span></span>
        <input className="input" maxLength={120} value={f.title} onChange={(e) => set({ title: e.target.value })} placeholder="e.g. Personal statement, start to finish" />
      </label>
      <label className="field" style={{ marginBottom: 0 }}>
        <span className="field-label">What&apos;s Included<span className="req" aria-hidden="true"> *</span></span>
        <textarea className="input" style={{ minHeight: 130 }} maxLength={5000} value={f.description} onChange={(e) => set({ description: e.target.value })} placeholder="What you'll do together, what you need from the student, and what they get back. Hours are used at the student's pace, so there's no due date." />
        <span className="field-help" style={{ color: words > 0 && words < GIG_DESCRIPTION_MIN_WORDS ? "var(--danger)" : undefined }}>{words} / {GIG_DESCRIPTION_MIN_WORDS} words minimum</span>
      </label>
      <div className="grid-2">
        <label className="field" style={{ marginBottom: 0 }}>
          <span className="field-label">Estimated Hours<span className="req" aria-hidden="true"> *</span></span>
          <input className={`input ${f.hours && !hoursOk ? "input-error" : ""}`} type="number" min={PACKAGE_MIN_MINUTES / 60} max={PACKAGE_MAX_MINUTES / 60} step={0.5} value={f.hours} onChange={(e) => set({ hours: e.target.value })} />
          <span className="field-help">{PACKAGE_MIN_MINUTES / 60} to {PACKAGE_MAX_MINUTES / 60} hours, in half-hour steps.</span>
        </label>
        <label className="field" style={{ marginBottom: 0 }}>
          <span className="field-label">Own Per-Hour Rate (Optional)</span>
          <input className={`input ${own === "bad" ? "input-error" : ""}`} type="number" min={RATE_MIN_CENTS / 100} max={RATE_MAX_CENTS / 100} step={1} value={f.rate} onChange={(e) => set({ rate: e.target.value })} placeholder={`${rate / 100} (your hourly rate)`} />
          <span className="field-help" style={{ color: own === "bad" ? "var(--danger)" : undefined }}>{own === "bad" ? RATE_RULE : "Leave empty to use your hourly rate."}</span>
        </label>
      </div>
      <div className="field" style={{ marginBottom: 0 }}>
        <span className="field-label">Format<span className="req" aria-hidden="true"> *</span></span>
        <Seg label="Format" options={FORMATS} value={f.format} onChange={(v) => set({ format: v })} />
      </div>
      <div className="grid-2">
        <label className="field" style={{ marginBottom: 0 }}>
          <span className="field-label">Topic (Optional, Helps Students Find It)</span>
          <select className="input" value={f.service} onChange={(e) => set({ service: e.target.value })}>
            <option value="">No Topic</option>
            {SERVICES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
        </label>
        {f.service === "OTHER" && (
          <label className="field" style={{ marginBottom: 0 }}>
            <span className="field-label">Name the Topic</span>
            <input className="input" maxLength={SERVICE_OTHER_MAX} value={f.serviceOther} onChange={(e) => set({ serviceOther: e.target.value })} placeholder="e.g. CASPer prep" />
          </label>
        )}
      </div>
      <div className="field" style={{ marginBottom: 0 }}>
        <span className="field-label">Cover Photo (Optional)</span>
        <span className="field-help">Shown behind the title on your profile, with a dark fade so the title stays readable.</span>
        <ImageFocusEditor value={f.coverUrl} onChange={(v) => set({ coverUrl: v })} uploadEndpoint="/api/gigs/cover-upload" crops={[{ w: 220, h: 120 }, { w: 120, h: 120 }]} />
      </div>
      {hoursOk && own !== "bad" && <div className="alert alert-blue"><b>Price:</b> {priceMath(minutes, effective)}</div>}
      <MentorAgreement checked={agreed} onChange={(v) => { setAgreed(v); if (v) setError(""); }} compact />
      {error && <div role="alert" className="alert alert-danger">{error}</div>}
      <div className="row">
        <button className="btn btn-primary" disabled={saving} onClick={save}>{saving ? "Saving…" : gigId ? "Save Package" : "Publish Package"}</button>
        <button className="btn btn-ghost" onClick={() => { forget(); onCancel(); }}>Cancel</button>
      </div>
    </div>
  );
}
