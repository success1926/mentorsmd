import { postJson } from "@/lib/postJson";
import { toast } from "./toast";

// Sends something to the Notebook's API. Throws with words to show.
export async function send(url: string, body: unknown, method: "POST" | "PATCH" | "DELETE" = "POST") {
  const { ok, data } = await postJson(url, body, method);
  if (!ok) throw new Error(data.error || "Something went wrong. Please try again.");
  return data;
}
export const bulk = (body: Record<string, unknown>) => send("/api/writing/bulk", body);
// For buttons with nowhere of their own to show a problem.
export async function act(fn: () => Promise<unknown>) {
  try {
    await fn();
  } catch (e) {
    toast((e as Error).message, { error: true });
  }
}
// A page of the Notebook. history, not the router: the lists are already loaded, so nothing is fetched again.
export const goTo = (path: string) => window.history.pushState(null, "", path);
