"use client";

import { useEffect, useRef, useState } from "react";
import { isLive, onLive } from "@/lib/realtimeClient";
import { postJson } from "@/lib/postJson";

// Same pattern as useConversation, but for the separate dispute thread on
// an order - different endpoint, different live event ("dispute-message"),
// different participant set (student, mentor, and the admins who handle
// disputes, rather than just two fixed people).
export function useDisputeThread(orderId: string) {
  const [messages, setMessages] = useState<any[]>([]);
  const [loadFailed, setLoadFailed] = useState(false);
  const reloadRef = useRef<() => void>(() => {});

  useEffect(() => {
    if (!orderId) return;
    let alive = true;

    const load = () =>
      fetch(`/api/orders/${orderId}/dispute-messages`)
        .then((res) => (res.ok ? res.json() : Promise.reject(new Error("Not loaded"))))
        .then((data) => {
          if (!alive) return;
          setMessages(data.messages || []);
          setLoadFailed(false);
        })
        .catch(() => alive && setLoadFailed(true));
    reloadRef.current = load;
    load();
    const back = () => { if (document.visibilityState === "visible") load(); };
    document.addEventListener("visibilitychange", back);
    window.addEventListener("online", back);

    const off = onLive((event, payload) => {
      if (event !== "dispute-message" || payload?.orderId !== orderId || !payload.message) return;
      setMessages((prev) => (prev.some((m) => m.id === payload.message.id) ? prev : [...prev, payload.message]));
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
  }, [orderId]);

  // Returns what went wrong, or null when it was sent.
  async function sendMessage(body: string): Promise<string | null> {
    const { ok, data } = await postJson(`/api/orders/${orderId}/dispute-messages`, { body });
    if (!ok) return data.error || "Couldn't send your reply. Please try again.";
    if (data.message) setMessages((prev) => (prev.some((m) => m.id === data.message.id) ? prev : [...prev, data.message]));
    return null;
  }

  return { messages, sendMessage, loadFailed, reload: () => reloadRef.current() };
}
