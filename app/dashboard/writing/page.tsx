import { redirect } from "next/navigation";

// The Writing Room became the Notebook (Dec 2026). Old links still work.
export default function OldWritingPage() {
  redirect("/dashboard/notebook");
}
