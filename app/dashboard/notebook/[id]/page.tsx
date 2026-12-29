import { redirect } from "next/navigation";
import { getSession, sessionUser } from "@/lib/session";
import { FilePage } from "@/components/notebook/FilePage";

export const dynamic = "force-dynamic";

// One Notebook file (components/notebook/FilePage.tsx).
export default async function NotebookFilePage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = sessionUser(await getSession());
  if (!me) redirect(`/login?callbackUrl=/dashboard/notebook/${params.id}`);
  if (me.role === "ADMIN") redirect(`/admin/writing/${params.id}`);
  return (
    <div className="page">
      <FilePage docId={params.id} meId={me.id} />
    </div>
  );
}
