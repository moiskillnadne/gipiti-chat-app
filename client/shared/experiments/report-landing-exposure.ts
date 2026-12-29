import { setExperiment, track } from "@/client/shared/analytics/analytics";
import { whenPageActivated } from "@/client/shared/analytics/prerender";
import {
  isForcedExposure,
  LANDING_EXPERIMENT_NAME,
  type LandingFallbackReason,
  type LandingVariant,
  readFallbackReason,
} from "@/lib/experiments/landing-experiment";

import { rememberVariant } from "./current-variant";

export type LandingExposureMarks = {
  isForced: boolean;
  /** Set when the split did not choose the page. */
  fallbackReason: LandingFallbackReason | null;
};

/**
 * How the page on screen was chosen. Read once when it mounts: a later answer
 * changes the cookies, but not the page.
 */
export const readLandingExposureMarks = (
  variant: LandingVariant
): LandingExposureMarks => ({
  isForced: isForcedExposure(document.cookie),
  fallbackReason: readFallbackReason(document.cookie, variant),
});

/**
 * Sets the variant for every later event of the tab, then records the
 * exposure. A fallback page sets no variant: its visitor is not in the old
 * half. Nothing happens for a prerendered page until it is opened.
 */
export const reportLandingExposure = (
  variant: LandingVariant,
  { isForced, fallbackReason }: LandingExposureMarks
): void => {
  whenPageActivated(() => {
    const isFallback = fallbackReason !== null;
    if (!isFallback) {
      setExperiment(LANDING_EXPERIMENT_NAME, variant);
      rememberVariant(variant);
    }
    track("experiment_viewed", {
      experiment: LANDING_EXPERIMENT_NAME,
      variant,
      isForced,
      isFallback,
      ...(fallbackReason === null ? {} : { fallbackReason }),
    });
  });
};
