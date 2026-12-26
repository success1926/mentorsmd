import { TwoStepVerify } from "@/components/TwoStepVerify";
import { safeNext } from "@/lib/sessionRules";

export const metadata = { title: "2-step verification", robots: { index: false } };

// The code step at login for mentors, and for students who turned 2-step
// on (admins use /admin/verify). proxy.ts sends people here, with the
// page they were going to as ?next=.
export default async function TwoStepPage(props: { searchParams: Promise<{ next?: string }> }) {
  const searchParams = await props.searchParams;
  return <TwoStepVerify next={safeNext(searchParams?.next, "/dashboard")} />;
}
