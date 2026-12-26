import { Inbox } from "@/components/Inbox";

export const metadata = { title: "Messages" };

export default async function MessageThreadPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  return <Inbox selectedId={params.id} />;
}
