import { notFound } from "next/navigation";
import { consentByViewToken } from "@/lib/minors";
import { prisma } from "@/lib/prisma";
import { ParentNotebook } from "@/components/notebook/ParentPages";

export const dynamic = "force-dynamic";
export const metadata = { title: "Notebook", robots: { index: false } };

// The parent page's Notebook (a student under 18): only while the student
// has "Let My Parent Read Along" on.
export default async function ParentNotebookPage(props: { params: Promise<{ token: string }> }) {
  const { token } = await props.params;
  const consent = await consentByViewToken(token);
  if (!consent) notFound();
  const student = await prisma.user.findUnique({ where: { id: consent.userId }, select: { writingParentView: true, minorStatus: true } });
  if (!student?.writingParentView || student.minorStatus !== "CONSENTED") notFound();
  return <ParentNotebook studentId={consent.userId} base={`/parent/${token}/writing`} back={`/parent/${token}`} />;
}
