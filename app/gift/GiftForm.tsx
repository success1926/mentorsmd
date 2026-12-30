"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useBackFromStripe } from "@/lib/hooks/useBackFromStripe";
import { Honeypot, useRecaptcha, RecaptchaNotice } from "@/components/FormGuards";
import { money } from "@/lib/format";
import { Alert, Field } from "@/components/ui";
import { useFormDraft } from "@/lib/formDraft";
import { GIFT_MAX_CENTS, GIFT_MIN_CENTS, GIFT_NOTE_MAX, GIFT_PRESETS_CENTS, parseGiftDollars } from "@/lib/giftOptions";

import { GIFT_PREVIEW } from "./GiftCard";

export type GiftOffer = { id: string; title: string; mentorName: string; mentorId: string; hours: string; priceCents: number };

// The /gift form: the parent, the student, what to buy, then Stripe.
export function GiftForm({ offer }: { offer: GiftOffer | null }) {
  const recaptcha = useRecaptcha();
  const [f, setF] = useState({ parentName: "", parentEmail: "", studentName: "", studentEmail: "", note: "" });
  const [preset, setPreset] = useState<number | "custom">(GIFT_PRESETS_CENTS[0]);
  const [custom, setCustom] = useState("");
  const [under18, setUnder18] = useState<boolean | null>(null);
  useFormDraft("gift", { f, preset, custom, under18 }, (v) => { setF((x) => ({ ...x, ...v.f })); setPreset(v.preset); setCustom(v.custom); setUnder18(v.under18); }, (v) => Object.values(v.f).every((x) => !x));
  const [trap, setTrap] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useBackFromStripe(() => setBusy(false));
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });

  const amountCents = offer ? offer.priceCents : preset === "custom" ? parseGiftDollars(custom) : preset;
  const sameEmail = !!f.studentEmail.trim() && f.studentEmail.trim().toLowerCase() === f.parentEmail.trim().toLowerCase();

  // The gift card beside the form shows the amount and note as they're typed.
  useEffect(() => {
    window.dispatchEvent(new CustomEvent(GIFT_PREVIEW, { detail: { cents: amountCents || 0, note: f.note } }));
  }, [amountCents, f.note]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (sameEmail) return setError("Use your student's own email address, not yours: it's where they'll log in.");
    if (under18 === null) return setError("Tell us whether your student is under 18.");
    if (!offer && !amountCents) return setError(`Pick an amount between ${money(GIFT_MIN_CENTS)} and ${money(GIFT_MAX_CENTS)} (whole dollars).`);
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/gift/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...f,
          under18,
          ...(offer ? { gigId: offer.id } : { amount: (amountCents || 0) / 100 }),
          website: trap,
          recaptchaToken: await recaptcha("gift"),
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (res.ok && d.url) {
        window.location.href = d.url; // Stripe Checkout
        return;
      }
      setError(d.error || "Couldn't start checkout. Please try again.");
    } catch {
      setError("Couldn't start checkout. Please try again.");
    }
    setBusy(false);
  }

  return (
    <form onSubmit={submit} className="card stack fields-tight" style={{ gap: 18 }}>
      {offer ? (
        <Alert tone="blue" className="stack-sm">
          <b>{offer.title}</b>
          <span className="small">
            {offer.hours} with <Link href={`/mentors/${offer.mentorId}`} className="link">{offer.mentorName}</Link> · {money(offer.priceCents)}
          </span>
          <span className="small">
            Tip: it&apos;s best if your student has messaged {offer.mentorName.split(" ")[0]} or had a free intro call first, so they know it&apos;s a good fit. Not sure? <Link href="/gift" className="link">Give credit instead</Link>.
          </span>
        </Alert>
      ) : (
        <fieldset className="stack-sm" style={{ border: "none", padding: 0, margin: 0 }}>
          <legend className="field-label">Amount of Credit</legend>
          <div className="seg">
            {GIFT_PRESETS_CENTS.map((c) => (
              <button key={c} type="button" className="seg-opt" aria-pressed={preset === c} onClick={() => setPreset(c)}>{money(c).replace(".00", "")}</button>
            ))}
            <button type="button" className="seg-opt" aria-pressed={preset === "custom"} onClick={() => setPreset("custom")}>Other Amount</button>
          </div>
          {preset === "custom" && (
            <div style={{ maxWidth: 220 }}>
              <Field id="gift-amount" label="Amount in Dollars" help={`${money(GIFT_MIN_CENTS).replace(".00", "")} to ${money(GIFT_MAX_CENTS).replace(".00", "")}, whole dollars.`}>
                <input className="input" inputMode="numeric" placeholder="e.g. 150" value={custom} onChange={(e) => setCustom(e.target.value)} />
              </Field>
            </div>
          )}
        </fieldset>
      )}

      <div className="stack-sm">
        <b>You</b>
        <Field id="gift-parent-name" label="Your Full Name">
          <input className="input" autoComplete="name" value={f.parentName} onChange={set("parentName")} required maxLength={100} />
        </Field>
        <Field id="gift-parent-email" label="Your Email" help="Your receipt and your private gift page go here.">
          <input className="input" type="email" autoComplete="email" value={f.parentEmail} onChange={set("parentEmail")} required maxLength={254} />
        </Field>
      </div>

      <div className="stack-sm">
        <b>Your Student</b>
        <Field id="gift-student-name" label="Their Full Name">
          <input className="input" autoComplete="off" value={f.studentName} onChange={set("studentName")} required maxLength={100} />
        </Field>
        <Field
          id="gift-student-email"
          label="Their Email"
          help="The email they use (or will use) to log in to MentorsMD. If they already have an account, use that email."
          error={sameEmail ? "Use your student's own email address, not yours." : undefined}
        >
          <input className="input" type="email" autoComplete="off" value={f.studentEmail} onChange={set("studentEmail")} required maxLength={254} />
        </Field>
        <fieldset className="stack-sm" style={{ border: "none", padding: 0, margin: 0 }}>
          <legend className="field-label">Is Your Student Under 18?</legend>
          <div className="seg">
            <button type="button" className="seg-opt" aria-pressed={under18 === false} onClick={() => setUnder18(false)}>18 or Over</button>
            <button type="button" className="seg-opt" aria-pressed={under18 === true} onClick={() => setUnder18(true)}>Under 18</button>
          </div>
          {under18 && (
            <span className="text-muted small">
              Students under 18 need a parent or guardian&apos;s consent before they can use MentorsMD. Buying a gift doesn&apos;t count as consent: once your student sets up their account, we email the parent they name a short consent form to sign.
            </span>
          )}
        </fieldset>
        <Field id="gift-note" label="A Note to Your Student" optional help="Included in the email we send them.">
          <textarea className="input" rows={3} maxLength={GIFT_NOTE_MAX} value={f.note} onChange={set("note")} placeholder="Good luck this cycle!" />
        </Field>
      </div>

      <Alert tone="danger">
        <b>Everything stays on MentorsMD.</b> If your student goes outside MentorsMD to message, call, write, plan or pay, there&apos;s no refund and no credit.
      </Alert>
      <Honeypot value={trap} onChange={setTrap} />
      {error && <Alert tone="danger">{error}</Alert>}
      <button className="btn btn-primary btn-lg" style={{ alignSelf: "flex-start" }} disabled={busy}>
        {busy ? "Opening checkout…" : amountCents ? `Continue to Payment: ${money(amountCents)}` : "Continue to Payment"}
      </button>
      <span className="text-muted small">
        Paid securely by card through Stripe. Refunds go to your student as MentorsMD credit (see the <Link href="/terms" className="link">Terms</Link>).
      </span>
      <RecaptchaNotice />
    </form>
  );
}
