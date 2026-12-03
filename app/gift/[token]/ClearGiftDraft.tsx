"use client";

import { useEffect } from "react";
import { clearDraft } from "@/lib/formDraft";

// Back from paying: the gift form starts fresh next time.
export function ClearGiftDraft() {
  useEffect(() => clearDraft("gift"), []);
  return null;
}
