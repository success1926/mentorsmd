import { FilePage } from "@/components/notebook/FilePage";

// Admin -> Student Notebooks -> one file: read-only, every draft, every
// mentor's comments and the full History.
export default async function AdminNotebookFilePage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  return (
    <div className="page">
      <FilePage docId={params.id} admin />
    </div>
  );
}
