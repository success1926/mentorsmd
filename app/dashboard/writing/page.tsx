import { redirect } from "next/navigation";
import { getSession, sessionUser } from "@/lib/session";
import { WritingHome } from "@/components/writing/WritingHome";

export const dynamic = "force-dynamic";

// Writing Room (lib/writing.ts): the student's documents, or a mentor's
// "Student writing". Admins read everything in Admin -> Student writing.
export default async function WritingPage() {
  const me = sessionUser(await getSession());
  if (!me) redirect("/login?callbackUrl=/dashboard/writing");
  if (me.role === "ADMIN") redirect("/admin/writing");
  return (
    <div className="page stack-lg" style={{ gap: 24 }}>
      <WritingHome />
    </div>
  );
}
