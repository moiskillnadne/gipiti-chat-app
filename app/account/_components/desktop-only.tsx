"use client";

import type { ReactNode } from "react";
import { useIsDesktop } from "../_lib/use-is-desktop";

/**
 * Mounts its children on a desktop only. Hiding with CSS would still run their
 * requests on a phone.
 */
export function DesktopOnly({ children }: { children: ReactNode }) {
  return useIsDesktop() ? children : null;
}
