"use client";

import { useState } from "react";
import { Modal } from "@/components/Modal";
import { Field } from "@/components/ui";
import { EMPTY_PARENT, parentComplete } from "@/components/SignupFields";
import { postJson } from "@/lib/postJson";

// Admin -> Under 18: put a different parent or guardian on file for a
// student (a wrong email, or the family asked us after someone said no).
export function ChangeParent({ student, onDone }: { student: { id: string; name: string; minorStatus: string }; onDone: (notice: { ok: boolean; text: string }) => void }) {
  const [open, setOpen] = useState(false);
  const [parent, setParent] = useState(EMPTY_PARENT);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const id = `parent-${student.id}`;
  const set = (k: keyof typeof parent) => (e: React.ChangeEvent<HTMLInputElement>) => setParent({ ...parent, [k]: e.target.value });

  function start() {
    setParent(EMPTY_PARENT);
    setReason("");
    setError("");
    setOpen(true);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const { ok, data } = await postJson("/api/admin/minors", { action: "change", userId: student.id, ...parent, reason });
    setBusy(false);
    if (!ok) return setError(data.error || "That didn't work");
    setOpen(false);
    onDone(data.emailSent === false
      ? { ok: false, text: `${parent.parentName.trim()} is now on file, but the email failed to send. Use Email the Parent a New Link to try again.` }
      : { ok: true, text: `${parent.parentName.trim()} is now the parent or guardian on file for ${student.name}. We emailed them a consent link.` });
  }

  return (
    <>
      <button type="button" className="btn btn-sm" onClick={start}>Change Parent or Guardian</button>
      <Modal open={open} onClose={() => setOpen(false)} label="Change Parent or Guardian" dismissable={!busy}>
        <form className="stack-sm" onSubmit={submit}>
          <h2 className="modal-title">Change Parent or Guardian</h2>
          <p className="text-secondary small">
            For {student.name}. The new person gets an email asking for consent, and the earlier person&apos;s links stop working.{" "}
            {student.minorStatus === "CONSENTED"
              ? <b>The student&apos;s account and packages pause until the new person consents.</b>
              : "The student's account stays paused until they consent."}
          </p>
          <Field id={`${id}-name`} label="Full Name">
            <input className="input" autoComplete="off" maxLength={100} value={parent.parentName} onChange={set("parentName")} />
          </Field>
          <Field id={`${id}-email`} label="Email">
            <input className="input" type="email" autoComplete="off" maxLength={254} value={parent.parentEmail} onChange={set("parentEmail")} />
          </Field>
          <Field id={`${id}-phone`} label="Phone">
            <input className="input" type="tel" autoComplete="off" maxLength={30} value={parent.parentPhone} onChange={set("parentPhone")} />
          </Field>
          <Field id={`${id}-reason`} label="Reason (Kept on Record)" help="How you checked this is really their parent or guardian.">
            <textarea className="input" rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          {error && <div role="alert" className="alert alert-danger small">{error}</div>}
          <div className="confirm-dialog-actions">
            <button type="button" className="btn" disabled={busy} onClick={() => setOpen(false)}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={busy || !parentComplete(parent) || !reason.trim()}>{busy ? "Sending…" : "Save and Email Them"}</button>
          </div>
        </form>
      </Modal>
    </>
  );
}
