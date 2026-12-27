import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { checkIntegrationsFlag } from "./_lib/check-integrations-flag";

/**
 * Off for this visitor: the page does not exist. Asked here as well, above the
 * section's loading boundary, so that the answer's status is 404 too.
 */
export default async function AccountIntegrationsLayout({
  children,
}: {
  children: ReactNode;
}) {
  if (!(await checkIntegrationsFlag())) {
    notFound();
  }

  return children;
}
