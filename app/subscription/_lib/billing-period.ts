import type { BillingPeriodKey } from "@/server/modules/subscription/get-latest-subscription";

const PRICE_SUFFIX_BY_PERIOD: Record<BillingPeriodKey, string> = {
  daily: "/день",
  weekly: "/нед",
  monthly: "/мес",
  annual: "/год",
};

const DEFAULT_PERIOD: BillingPeriodKey = "monthly";

/** The wire value is an open enum: a period a newer server adds reads as monthly. */
export const toBillingPeriodKey = (billingPeriod: string): BillingPeriodKey =>
  Object.hasOwn(PRICE_SUFFIX_BY_PERIOD, billingPeriod)
    ? (billingPeriod as BillingPeriodKey)
    : DEFAULT_PERIOD;

/** The text after a price, e.g. "/мес". */
export const getPriceSuffix = (periodKey: BillingPeriodKey): string =>
  PRICE_SUFFIX_BY_PERIOD[periodKey];
