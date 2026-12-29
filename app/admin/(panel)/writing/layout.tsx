import "@/app/notebook.css";
import { AdminSection } from "@/components/admin/AdminSection";

export const metadata = { title: "Student Notebooks" };

export default function Layout({ children }: { children: React.ReactNode }) {
  return <AdminSection perm={"writing"}>{children}</AdminSection>;
}
