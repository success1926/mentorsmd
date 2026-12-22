"use client";

import { useEffect, useRef, useState } from "react";
import { isLive, onLive } from "@/lib/realtimeClient";
import { uploadFile } from "@/lib/upload";
import { postJson } from "@/lib/postJson";

// Drop this into any order/thread page: const { messages, sendMessage } =
// useConversation(conversationId). It loads history once, then keeps the
// list updated in real time as new messages arrive over Supabase Realtime
// (lib/realtimeClient.ts) - no manual refresh. If live updates aren't
// available, it checks for new messages every 20 seconds instead.
// Tells the top bar to refresh its unread badge.
export function notifyUnreadChanged() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event("mmd:unread-changed"));
}

// Errors the thread shows inline instead of a pop-up: a warning to
// confirm (off-site, ghostwriting, passwords), "confirm your email",
// blocked, paused.
export class SendError extends Error {
  constructor(message: string, public data: any) {
    super(message);
  }
}
const INLINE_CODES = ["WARNING", "EMAIL_UNVERIFIED", "BLOCKED_USER", "ON_HOLD", "BLOCKED", "LINKS_NEW_ACCOUNT", "LINK_SHORTENER", "LINK_UNSAFE"];

// What stays in the box after sending: anything typed while it was on its way.
export const stillToSend = (now: string, sent: string) => (now.startsWith(sent) ? now.slice(sent.length).trimStart() : now);

// Adds a message unless it's already in the list.
function addMessage(list: any[], message: any) {
  return list.some((m) => m.id === message.id) ? list : [...list, message];
}

// orderId (redesign Oct 2026): a package's own thread. Only that package's
// messages are shown, and messages sent are tagged with it.
export function useConversation(conversationId: string, orderId?: string) {
  const [messages, setMessages] = useState<any[]>([]);
  const [loadFailed, setLoadFailed] = useState(false); // the last load didn't work; messages already shown stay
  const reloadRef = useRef<() => void>(() => {});
  // The last uploaded file, so "Send anyway" after a warning doesn't
  // upload the same file twice.
  const lastUpload = useRef<{ file: File; path: string; name: string } | null>(null);

  useEffect(() => {
    if (!conversationId) return;
    let alive = true;

    // Loading the thread also marks it read on the server.
    const query = orderId ? `?orderId=${encodeURIComponent(orderId)}` : "";
    const load = () =>
      fetch(`/api/conversations/${conversationId}/messages${query}`)
        .then((res) => (res.ok ? res.json() : Promise.reject(new Error("Not loaded"))))
        .then((data) => {
          if (!alive) return;
          const loaded: any[] = data.messages || [];
          // Keep anything that arrived (or was sent) while this was loading.
          const newest = loaded.length ? new Date(loaded[loaded.length - 1].createdAt).getTime() : 0;
          setMessages((prev) => prev.filter((m) => new Date(m.createdAt).getTime() > newest).reduce(addMessage, loaded));
          setLoadFailed(false);
          notifyUnreadChanged();
        })
        .catch(() => alive && setLoadFailed(true));
    reloadRef.current = load;
    load();
    // Back on this tab, or back online: catch up on what was missed, and mark it read.
    const back = () => { if (document.visibilityState === "visible") load(); };
    document.addEventListener("visibilitychange", back);
    window.addEventListener("online", back);

    const off = onLive((event, payload) => {
      if (event !== "message" || payload?.conversationId !== conversationId || !payload.message) return;
      if (orderId && payload.message.orderId !== orderId) return;
      setMessages((prev) => addMessage(prev, payload.message));
      // The thread is open on screen, so this message counts as read.
      if (typeof document !== "undefined" && document.visibilityState === "visible") {
        fetch(`/api/conversations/${conversationId}/read${query}`, { method: "POST" })
          .then(notifyUnreadChanged)
          .catch(() => {});
      }
    });

    // Fallback when live updates aren't connected.
    const timer = setInterval(() => {
      if (!isLive() && document.visibilityState === "visible") load();
    }, 20_000);

    return () => {
      alive = false;
      off();
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("online", back);
      clearInterval(timer);
    };
  }, [conversationId, orderId]);

  async function sendMessage(body: string, file?: File, opts: { acknowledgeWarnings?: boolean } = {}) {
    let attachmentUrl: string | undefined;
    let attachmentName: string | undefined;

    if (file && lastUpload.current?.file === file) {
      attachmentUrl = lastUpload.current.path;
      attachmentName = lastUpload.current.name;
    } else if (file) {
      try {
        const up = await uploadFile("/api/upload", file, { conversationId });
        attachmentUrl = up.path;
        attachmentName = up.name;
        lastUpload.current = { file, path: up.path, name: up.name };
      } catch (err: any) {
        // Stop here (and keep the draft) rather than silently sending the
        // message without the file.
        alert(err?.message || "That file couldn't be uploaded");
        throw err;
      }
    }

    const { ok, status, data } = await postJson(`/api/conversations/${conversationId}/messages`, { body, attachmentUrl, attachmentName, acknowledgeWarnings: !!opts.acknowledgeWarnings, orderId: orderId || undefined });
    if (!ok) {
      if (status === 0) throw new SendError("Not sent. Check your connection and try again.", data);
      if (INLINE_CODES.includes(data.code)) throw new SendError(data.error || "Message not sent", data);
      alert(data.error || "Message failed to send");
      throw new Error(data.error || "Send failed");
    }
    lastUpload.current = null;
    // Show it straight away. The live update brings the same message back
    // (and to the other person); addMessage skips the duplicate.
    if (data.message) setMessages((prev) => addMessage(prev, data.message));
  }

  return { messages, sendMessage, loadFailed, reload: () => reloadRef.current() };
}
