import type { LandingVariant } from "@/lib/experiments/landing-experiment";

/** The tab's home page variant, for reports outside the analytics tracker. */
let currentVariant: LandingVariant | null = null;

export const rememberVariant = (variant: LandingVariant): void => {
  currentVariant = variant;
};

export const getCurrentVariant = (): LandingVariant | null => currentVariant;
