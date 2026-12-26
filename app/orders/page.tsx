import Link from "next/link";
import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { MyPackages } from "./MyPackages";

export const dynamic = "force-dynamic";

// My packages (/orders) is the student's list. Mentors keep their packages
// on Students & packages, admins in Admin -> Orders & payouts; each package
// page (/orders/[id]) is shared by all three.
export default async function OrdersPage(props: { searchParams: Promise<{ id?: string }> }) {
  const searchParams = await props.searchParams;
  const session = await getServerSession(authOptions);
  const user = session?.user as any;
  if (!user) return null; // proxy.ts sends logged-out visitors to /login
  // Old links (/orders?id=…) open the package page, for everyone.
  if (searchParams.id) redirect(`/orders/${encodeURIComponent(searchParams.id)}`);
  if (user.role === "SELLER") redirect("/dashboard/students");
  if (user.role === "ADMIN") redirect("/admin/orders");
  if (user.role !== "BUYER") {
    return (
      <div className="page-narrow">
        <div className="alert">My packages is for student accounts. <Link href="/" className="link">Go Home</Link></div>
      </div>
    );
  }
  return <MyPackages />;
}
