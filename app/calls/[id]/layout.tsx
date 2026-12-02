import { MentorArea } from "@/components/MentorArea";

// Browser tab title for this page (the page itself is a client component).
export const metadata = { title: "Video Call", robots: { index: false } };

export default function Layout({ children }: { children: React.ReactNode }) {
  return <MentorArea>{children}</MentorArea>;
}
