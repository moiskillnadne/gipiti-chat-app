"use client";

import { usePathname } from "next/navigation";
import type { ReactElement } from "react";

import type { SiteVariant } from "@/lib/experiments/site-experiment";
import { isReadySitePage, toPublicPath } from "@/lib/experiments/site-pages";

import { Exposure } from "./exposure";
import { FormVersion } from "./form-version";
import { Guards } from "./guards";

type SiteExperimentProps = {
  /** The layout this is mounted by: a static page knows its own variant. */
  variant: SiteVariant;
};

/**
 * What the test records about a page view. Mounted by the layouts of the old
 * and of the new pages; it does nothing on an address that is not switched yet,
 * because whoever sees it was not split.
 */
export function SiteExperiment({
  variant,
}: SiteExperimentProps): ReactElement | null {
  const path = toPublicPath(usePathname());

  if (!isReadySitePage(path)) {
    return null;
  }

  // Keyed by the address: a layout lives across client navigations.
  return (
    <>
      <Exposure key={`exposure:${path}`} variant={variant} />
      <Guards key={`guards:${path}`} />
      <FormVersion variant={variant} />
    </>
  );
}
