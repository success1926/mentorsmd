import { notFound } from "next/navigation";
import { consentByViewToken } from "@/lib/minors";
import { ParentFile } from "@/components/notebook/ParentPages";

export const dynamic = "force-dynamic";
export const metadata = { title: "Notebook", robots: { index: false } };

export default async function ParentNotebookFilePage(props: { params: Promise<{ token: string; docId: string }> }) {
  const { token, docId } = await props.params;
  const consent = await consentByViewToken(token);
  if (!consent) notFound();
  return (await ParentFile({ studentId: consent.userId, docId, base: `/parent/${token}/writing` })) ?? notFound();
}
