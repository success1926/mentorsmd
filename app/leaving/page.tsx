import Link from "next/link";
import { AuthShell } from "@/components/AuthShell";
import { Alert } from "@/components/ui";

export const metadata = { title: { absolute: "You're Leaving MentorsMD" }, robots: { index: false } };

// Every link inside a message opens this page first (#42), so nobody
// lands on an outside site thinking it's part of MentorsMD.
function safeTarget(raw: string | undefined): URL | null {
  if (!raw || raw.length > 2000) return null;
  try {
    const u = new URL(raw);
    return u.protocol === "https:" || u.protocol === "http:" ? u : null;
  } catch {
    return null;
  }
}

export default async function LeavingPage(props: { searchParams: Promise<{ url?: string }> }) {
  const searchParams = await props.searchParams;
  const target = safeTarget(searchParams?.url);
  return (
    <AuthShell title="One Quick Check" body="Links in messages can go anywhere, so we show you where before you leave." paint="blue">
      <div className="stack">
        <h1 className="auth-title">You&apos;re Leaving MentorsMD</h1>
        {target ? (
          <>
            <p className="text-secondary">This link was shared in a message. It goes to:</p>
            <p className="evidence" style={{ fontWeight: 600 }}>{target.hostname}</p>
            <p className="text-muted small" style={{ wordBreak: "break-all" }}>{target.href}</p>
            <Alert tone="warning" className="small">
              We don&apos;t control this site. Never enter a password (AMCAS, email or anything else) or pay for anything there. Payments for mentoring
              only happen on MentorsMD, where every hour is logged and our team can step in if something goes wrong.
            </Alert>
            <div className="row-wrap">
              <a href={target.href} className="btn btn-primary" rel="noopener noreferrer nofollow">Continue to {target.hostname}</a>
              <Link href="/messages" className="btn">Back to Messages</Link>
            </div>
          </>
        ) : (
          <>
            <p className="text-secondary">This link isn&apos;t valid.</p>
            <Link href="/messages" className="btn" style={{ alignSelf: "flex-start" }}>Back to Messages</Link>
          </>
        )}
      </div>
    </AuthShell>
  );
}
