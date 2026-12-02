import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { MentorShell } from "@/components/MentorShell";
import { hasReviewWall } from "@/lib/reviewWall";
import { StudentShell } from "@/components/StudentShell";

// Server wrapper for layouts that mentors and students share (/dashboard,
// /messages, /orders, /calendar, and the student-only /account, /credit,
// /receipts): mentors get the mentor area sidebar
// (components/MentorShell.tsx), students the student area sidebar
// (components/StudentShell.tsx, student area v2), everyone else (admins,
// logged out) sees the page as before.
export async function MentorArea({ children }: { children: React.ReactNode }) {
  const session = await getServerSession(authOptions);
  const role = (session?.user as any)?.role;
  if (role !== "SELLER" && role !== "BUYER") return <>{children}</>;
  // The Reviews link, as in the site's top bar (app/layout.tsx).
  const showReviews = await hasReviewWall().catch(() => false);
  if (role === "SELLER") return <MentorShell showReviews={showReviews}>{children}</MentorShell>;
  return <StudentShell showReviews={showReviews}>{children}</StudentShell>;
}
