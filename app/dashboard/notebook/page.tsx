import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getSession, sessionUser } from "@/lib/session";
import { LoadingBlock } from "@/components/ui";
import { NotebookHome } from "@/components/notebook/NotebookHome";

export const dynamic = "force-dynamic";

// The Notebook (lib/writing.ts): a student's folders and files, or the files
// a mentor's students shared. Admins read everything in Admin -> Student Notebooks.
export default async function NotebookPage() {
  const me = sessionUser(await getSession());
  if (!me) redirect("/login?callbackUrl=/dashboard/notebook");
  if (me.role === "ADMIN") redirect("/admin/writing");
  return (
    <div className="page">
      <Suspense fallback={<LoadingBlock cards={3} />}><NotebookHome meId={me.id} /></Suspense>
    </div>
  );
}
