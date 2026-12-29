import type { SiteVariant } from "@/lib/experiments/site-experiment";

/** The tab's variant of the public site, for reports outside the analytics tracker. */
let currentVariant: SiteVariant | null = null;

export const rememberVariant = (variant: SiteVariant): void => {
  currentVariant = variant;
};

export const getCurrentVariant = (): SiteVariant | null => currentVariant;
