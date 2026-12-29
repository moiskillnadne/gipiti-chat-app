import { setExperiment, track } from "@/client/shared/analytics/analytics";
import { whenPageActivated } from "@/client/shared/analytics/prerender";
import {
  isFallbackExposure,
  isForcedExposure,
  LANDING_EXPERIMENT_NAME,
  type LandingVariant,
} from "@/lib/experiments/landing-experiment";

export type LandingExposureMarks = {
  isForced: boolean;
  isFallback: boolean;
};

/**
 * How the page on screen was chosen. Read once when it mounts: a later answer
 * changes the cookies, but not the page.
 */
export const readLandingExposureMarks = (
  variant: LandingVariant
): LandingExposureMarks => ({
  isForced: isForcedExposure(document.cookie),
  isFallback: isFallbackExposure(document.cookie, variant),
});

/**
 * Sets the variant for every later event of the tab, then records the
 * exposure. A fallback page sets no variant: its visitor is not in the old
 * half. Nothing happens for a prerendered page until it is opened.
 */
export const reportLandingExposure = (
  variant: LandingVariant,
  { isForced, isFallback }: LandingExposureMarks
): void => {
  whenPageActivated(() => {
    if (!isFallback) {
      setExperiment(LANDING_EXPERIMENT_NAME, variant);
    }
    track("experiment_viewed", {
      experiment: LANDING_EXPERIMENT_NAME,
      variant,
      isForced,
      isFallback,
    });
  });
};
