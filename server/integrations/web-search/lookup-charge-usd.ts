import { LOOKUP_COST_ESTIMATE_USD } from "@/lib/billing/constants";

/**
 * What to charge for one successful lookup. A cost of 0 is not trusted: a
 * lookup is never free to us.
 */
export const lookupChargeUsd = (costUsd: number | null): number => {
  if (costUsd !== null && costUsd > 0) {
    return costUsd;
  }
  console.warn("[web-search] no cost from the gateway, charging the estimate", {
    costUsd,
    estimateUsd: LOOKUP_COST_ESTIMATE_USD,
  });

  return LOOKUP_COST_ESTIMATE_USD;
};
