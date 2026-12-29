import { notFound } from "next/navigation";
import { studentByParentToken } from "@/lib/writing";
import { ParentFile } from "@/components/notebook/ParentPages";

export const dynamic = "force-dynamic";
export const metadata = { title: "Notebook", robots: { index: false }, referrer: "no-referrer" };

export default async function ParentLinkFilePage(props: { params: Promise<{ key: string; docId: string }> }) {
  const { key, docId } = await props.params;
  const student = await studentByParentToken(key);
  if (!student) notFound();
  return (await ParentFile({ studentId: student.id, docId, base: `/parent/notebook/${key}` })) ?? notFound();
}
