import { WritingDoc } from "@/components/writing/WritingDoc";

// Admin -> Student writing -> one document: read-only, every draft, every
// mentor's comments and the full History.
export default async function AdminWritingDocPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  return (
    <div className="page">
      <WritingDoc docId={params.id} admin />
    </div>
  );
}
