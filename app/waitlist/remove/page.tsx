import { AuthShell } from "@/components/AuthShell";
import { RemoveFromWaitlist } from "./RemoveFromWaitlist";

export const metadata = { title: "Leave the Waitlist", robots: { index: false } };

// Opened from the "Remove me from the waitlist" link in the waitlist
// email. Nothing happens until they press the button, so email scanners
// that open links can't remove anyone.
export default async function WaitlistRemovePage(props: { searchParams: Promise<{ id?: string; sig?: string }> }) {
  const searchParams = await props.searchParams;
  return (
    <AuthShell>
      <div className="stack">
        <div className="stack-sm">
          <h1 className="auth-title">Leave the Waitlist</h1>
          <p className="text-secondary">We&apos;ll delete your email from the MentorsMD waitlist and won&apos;t email you about mentors joining again.</p>
        </div>
        <RemoveFromWaitlist id={searchParams?.id || ""} sig={searchParams?.sig || ""} />
      </div>
    </AuthShell>
  );
}
