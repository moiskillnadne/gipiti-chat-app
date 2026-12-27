import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { checkMemoryFlag } from "./_lib/check-memory-flag";

/**
 * Off for this visitor: the page does not exist. Asked here as well, above the
 * section's loading boundary, so that the answer's status is 404 too.
 */
export default async function AccountMemoryLayout({
  children,
}: {
  children: ReactNode;
}) {
  if (!(await checkMemoryFlag())) {
    notFound();
  }

  return children;
}
