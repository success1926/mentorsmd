import { redirect } from "next/navigation";

export default async function OldWritingDocPage(props: { params: Promise<{ id: string }> }) {
  redirect(`/dashboard/notebook/${(await props.params).id}`);
}
