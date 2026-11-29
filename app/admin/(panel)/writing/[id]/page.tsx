import { WritingDoc } from "@/components/writing/WritingDoc";

// Admin -> Student writing -> one document: read-only, every draft, every
// mentor's comments and the full History.
export default function AdminWritingDocPage({ params }: { params: { id: string } }) {
  return (
    <div className="page">
      <WritingDoc docId={params.id} admin />
    </div>
  );
}
