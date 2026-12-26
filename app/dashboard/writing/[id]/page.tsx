import { redirect } from "next/navigation";
import { getSession, sessionUser } from "@/lib/session";
import { WritingDoc } from "@/components/writing/WritingDoc";

export const dynamic = "force-dynamic";

// One Writing Room document: the student edits it, a mentor it's shared
// with comments on it (components/writing/WritingDoc.tsx).
export default async function WritingDocPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = sessionUser(await getSession());
  if (!me) redirect(`/login?callbackUrl=/dashboard/writing/${params.id}`);
  if (me.role === "ADMIN") redirect(`/admin/writing/${params.id}`);
  return (
    <div className="page">
      <WritingDoc docId={params.id} />
    </div>
  );
}
