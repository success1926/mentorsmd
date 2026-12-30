"use client";

import { useEffect } from "react";
import { clearDraft, useFormDraft } from "@/lib/formDraft";
import { useUnsavedWarning } from "@/lib/hooks/useUnsavedWarning";

// For a form with a Save button: asks before leaving with changes that aren't
// saved, and puts them back after the browser's Back button or a reload,
// which can't be asked about properly. `dirty`: anything differs from what was
// last saved. Returns a function that forgets the kept copy (Cancel, or a form
// that closes as it saves).
export function useUnsavedForm<T>(key: string, value: T, restore: (saved: T) => void, dirty: boolean, confirm: Parameters<typeof useUnsavedWarning>[1]) {
  const forget = () => clearDraft(key);
  useFormDraft(key, value, restore, () => !dirty);
  useEffect(() => {
    if (!dirty) clearDraft(key);
  }, [key, dirty]);
  useUnsavedWarning(dirty, confirm, forget);
  return forget;
}
