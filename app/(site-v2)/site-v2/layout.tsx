import type { ReactElement, ReactNode } from "react";

import { SiteExperiment } from "@/components/experiments/site-experiment";
import { WebMcpTools } from "@/components/landing/webmcp-tools";

export default function SiteV2Layout({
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
      <SiteExperiment variant="new" />
      {/* Marks the new version for the e2e tests; it takes no box. */}
      <div className="contents" data-site="v2">
        {children}
      </div>
    </>
  );
}
