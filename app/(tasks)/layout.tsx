import type { ReactElement, ReactNode } from "react";

import { WebMcpTools } from "@/components/landing/webmcp-tools";

/**
 * Public pages with one version for everyone: the landings by task and the
 * account deletion page. They have the look of the new public site and are not
 * part of its A/B test, so there is no `SiteExperiment`.
 */
export default function TasksLayout({
  children,
}: {
  children: ReactNode;
}): ReactElement {
  return (
    <>
      {/* `body` must not be a scroll container (globals.css hides its x
          overflow), or the sticky header would not stick. The page clips its own
          x overflow instead. */}
      <style>
        {
          "html, body { background-color: var(--paper); } body { overflow: visible; }"
        }
      </style>
      <WebMcpTools />
      {children}
    </>
  );
}
