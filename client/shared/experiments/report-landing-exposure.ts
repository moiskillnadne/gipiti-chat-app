import { setExperiment, track } from "@/client/shared/analytics/analytics";
import { whenPageActivated } from "@/client/shared/analytics/prerender";
import {
  isForcedExposure,
  LANDING_EXPERIMENT_NAME,
  type LandingVariant,
} from "@/lib/experiments/landing-experiment";

/**
 * Sets the variant for every later event of the tab, then records the
 * exposure. Nothing happens for a prerendered page until it is opened.
 */
export const reportLandingExposure = (variant: LandingVariant): void => {
  whenPageActivated(() => {
    setExperiment(LANDING_EXPERIMENT_NAME, variant);
    track("experiment_viewed", {
      experiment: LANDING_EXPERIMENT_NAME,
      variant,
      isForced: isForcedExposure(document.cookie),
    });
  });
};
