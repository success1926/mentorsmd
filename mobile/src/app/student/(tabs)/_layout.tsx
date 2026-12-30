import { useEffect } from "react";
import { useReloadOnFocus } from "../../../components/mentorSheets";
import { AreaTabs } from "../../../components/tabs";
import { useApi } from "../../../lib/api";

// The Messages badge is the unread count the website's top bar shows
// (/api/me/nav), checked every 30 seconds, when you come back from a
// conversation, and when the app comes back to the front.
export default function StudentTabs() {
  const nav = useApi<{ unread: number }>("/api/me/nav");
  const { reload, poll } = nav;
  useReloadOnFocus(reload);
  useEffect(() => {
    const t = setInterval(poll, 30_000);
    return () => clearInterval(t);
  }, [poll]);
  return (
    <AreaTabs tabs={[
      { name: "index", title: "Home", icon: "home" },
      { name: "packages", title: "Packages", icon: "package" },
      { name: "messages", title: "Messages", icon: "message-square", badge: nav.data?.unread || 0 },
      { name: "find", title: "Find", icon: "search" },
      { name: "more", title: "More", icon: "more-horizontal" },
    ]} />
  );
}
