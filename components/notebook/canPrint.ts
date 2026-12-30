import { useSession } from "next-auth/react";

// Whether to offer Print. Not inside the phone app's own window (a login the
// app made, lib/appWeb.ts), where printing does nothing.
export function useCanPrint() {
  const { data } = useSession();
  return !(data?.user as { appWeb?: boolean } | undefined)?.appWeb;
}
