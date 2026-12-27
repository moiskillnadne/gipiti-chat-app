"use client";

import { useEnableMemoryFlag } from "@/contexts/memory-flag-context";

/** Draws nothing: rendered only while the flag is on, and says so. */
export function MemoryFlagMarker(): null {
  useEnableMemoryFlag();

  return null;
}
