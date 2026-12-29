import { notFound } from "next/navigation";
import { studentByParentToken } from "@/lib/writing";
import { ParentNotebook } from "@/components/notebook/ParentPages";

export const dynamic = "force-dynamic";
export const metadata = { title: "Notebook", robots: { index: false }, referrer: "no-referrer" };

// An adult student's private link for their parent (lib/writing.ts studentByParentToken).
export default async function ParentLinkPage(props: { params: Promise<{ key: string }> }) {
  const { key } = await props.params;
  const student = await studentByParentToken(key);
  if (!student) notFound();
  return <ParentNotebook studentId={student.id} base={`/parent/notebook/${key}`} />;
}
