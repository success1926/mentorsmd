// Sends JSON to one of our own routes and never throws: a dropped connection comes back as { ok: false } with a
// plain message, so a button can always stop "Saving…" and show what happened. The server's own error is passed on as is.
export const CANT_CONNECT = "Couldn't connect. Check your connection and try again.";

export async function postJson(url: string, body?: unknown, method: "POST" | "PATCH" | "PUT" | "DELETE" = "POST"): Promise<{ ok: boolean; status: number; data: any }> {
  try {
    const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data: data ?? {} };
  } catch {
    return { ok: false, status: 0, data: { error: CANT_CONNECT } }; // status 0: never reached the website
  }
}
