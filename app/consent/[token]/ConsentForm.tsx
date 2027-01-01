"use client";

import { useState } from "react";
import { Alert, Field } from "@/components/ui";
import { useConfirm } from "@/components/ConfirmDialog";
import { fmtDay } from "@/lib/format";
import { postJson } from "@/lib/postJson";

export function ConsentForm({ token, studentName, expiresAt }: { token: string; studentName: string; expiresAt: string }) {
  const [signature, setSignature] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<"consent" | "decline" | null>(null);
  const { confirm: ask, dialog } = useConfirm();
  const first = studentName.split(" ")[0];

  async function send(action: "consent" | "decline") {
    if (action === "decline" && !(await ask({ title: `Don't Allow ${first} to Use MentorsMD?`, body: "Their account stays paused.", confirmLabel: "Don't Allow", danger: true }))) return;
    setBusy(true);
    setError("");
    const { ok, data: d } = await postJson(`/api/consent/${token}`, { action, signature, confirm });
    setBusy(false);
    if (!ok) return setError(d.error || "Something went wrong");
    setDone(action);
  }

  if (done) {
    return (
      <Alert tone={done === "consent" ? "success" : "warning"} className="stack-sm">
        {done === "consent" ? (
          <>
            <b>Thank you. Your consent is recorded and {first}&apos;s account is now active.</b>
            <span>We emailed you a private link where you can see {first}&apos;s orders and calls, or withdraw your consent at any time. You&apos;ll also get a receipt for every order.</span>
          </>
        ) : (
          <>
            <b>Got it. {first}&apos;s account stays paused.</b>
            <span>We&apos;ve let them know. Nothing else is needed from you.</span>
          </>
        )}
      </Alert>
    );
  }

  return (
    <section className="pr-step">
      {dialog}
      <h2><span aria-hidden="true">3</span>Sign</h2>
      <div className="pr-sign">
      <label className="check" style={{ alignItems: "flex-start" }}>
        <input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} style={{ marginTop: 3 }} />
        <span>
          I am {studentName}&apos;s parent or legal guardian. I have read the Parental Consent form and the Terms of Service, and I consent to {first} using MentorsMD.
        </span>
      </label>
      <Field id="consent-signature" label="Type Your Full Name as Your Signature" help="Typing your name here counts as your electronic signature. We record it with the date, time, your IP address and browser.">
        <input className="input" autoComplete="name" value={signature} onChange={(e) => setSignature(e.target.value)} placeholder="First and last name" />
      </Field>
      {error && <Alert tone="danger">{error}</Alert>}
      <div className="row-wrap">
        <button className="btn btn-primary btn-lg" disabled={busy || !confirm || signature.trim().length < 3} onClick={() => send("consent")}>
          {busy ? "Saving…" : "I Consent"}
        </button>
        <button className="btn btn-ghost" disabled={busy} onClick={() => send("decline")}>I Don&apos;t Consent</button>
      </div>
      {/* The parent's own day, which can differ from the server's. */}
      <span className="text-muted small" suppressHydrationWarning>This link works until {fmtDay(expiresAt)}.</span>
      </div>
    </section>
  );
}
