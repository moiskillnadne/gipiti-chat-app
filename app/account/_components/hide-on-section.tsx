"use client";

import { useSelectedLayoutSegment } from "next/navigation";
import type { ReactNode } from "react";

/**
 * Leaves its content out while the named section is open, where the page says
 * the same itself. A phone hides the whole column then anyway.
 */
export function HideOnSection({
  segment,
  children,
}: {
  segment: string;
  children: ReactNode;
}): ReactNode {
  return useSelectedLayoutSegment() === segment ? null : children;
}
