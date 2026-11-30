/** Keys of `auth.subscription.plansPage` that say how often a plan is charged. */
export type OfferPeriodTextKeys = {
  /** "в месяц" (next to the price) */
  per: string;
  /** "каждый месяц" (inside a sentence) */
  each: string;
};

const PERIOD_TEXT_KEYS: Record<string, OfferPeriodTextKeys> = {
  daily: { per: "perDay", each: "eachDay" },
  weekly: { per: "perWeek", each: "eachWeek" },
  monthly: { per: "perMonth", each: "eachMonth" },
  annual: { per: "perYear", each: "eachYear" },
};

const GENERIC_PERIOD_TEXT_KEYS: OfferPeriodTextKeys = {
  per: "perPeriod",
  each: "eachPeriod",
};

/**
 * Which texts describe a plan's billing period. A period the page has no
 * words for (a newer one, or every second month) gets the generic "per
 * period" rather than a wrong word.
 */
export const getOfferPeriodTextKeys = ({
  billingPeriod,
  billingPeriodCount,
}: {
  billingPeriod: string;
  billingPeriodCount: number;
}): OfferPeriodTextKeys => {
  if (billingPeriodCount !== 1) {
    return GENERIC_PERIOD_TEXT_KEYS;
  }

  return PERIOD_TEXT_KEYS[billingPeriod] ?? GENERIC_PERIOD_TEXT_KEYS;
};
