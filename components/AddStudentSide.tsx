"use client";

import { useState } from "react";
import { AgreementCheckbox } from "@/components/SignupFields";
import { SettingsSection } from "@/components/SettingsSection";
import { SwitchSideButton, useSwitchSide } from "@/components/SwitchSide";
import { useNavStatus } from "@/components/NavStatus";
import { Alert } from "@/components/ui";

// Mentor Settings: add a student account to the same login (lib/sides.ts,
// POST /api/me/sides), or switch to it once there is one.
export function AddStudentSide({ linked }: { linked: boolean }) {
  const nav = useNavStatus();
  const switchTo = useSwitchSide();
  const [open, setOpen] = useState(false);
  const [dob, setDob] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Linked, but closed by our team: nothing to offer here.
  if (!nav || (linked && !nav.otherSide)) return null;

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/me/sides", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ dateOfBirth: dob, agreed }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) setError(d.error || "That didn't work. Please try again.");
      else if (await switchTo("BUYER")) return; // stays busy while the page changes
      else setError("Your student account is ready. Reload the page, then use Switch to Student in the menu.");
    } catch {
      setError("Couldn't reach MentorsMD. Check your connection and try again.");
    }
    setBusy(false);
  }

  return (
    <SettingsSection
      id="student-account"
      title="Student Account"
      description={nav.otherSide
        ? "You have a student account on this same login. Its messages, packages and payments are separate from your mentor account."
        : "Want help from a mentor yourself? Add a student account to this same login. Its messages, packages and payments stay separate from your mentor account, and you can switch between the two from the menu."}
    >
      {nav.otherSide ? (
        <SwitchSideButton className="btn" />
      ) : !open ? (
        <button type="button" className="btn" style={{ alignSelf: "flex-start" }} onClick={() => setOpen(true)}>Add a Student Account</button>
      ) : (
        <form onSubmit={add} className="stack-sm">
          <label className="field" style={{ marginBottom: 0 }}>
            <span className="field-label">Date of Birth</span>
            <input className="input" type="date" autoComplete="bday" value={dob} onChange={(e) => setDob(e.target.value)} />
          </label>
          <AgreementCheckbox checked={agreed} onChange={setAgreed} />
          {error && <Alert tone="danger">{error}</Alert>}
          <div className="settings-save">
            <button className="btn btn-primary" disabled={busy || !dob || !agreed}>{busy ? "Adding…" : "Add Student Account"}</button>
            <button type="button" className="btn" disabled={busy} onClick={() => setOpen(false)}>Cancel</button>
          </div>
        </form>
      )}
    </SettingsSection>
  );
}
