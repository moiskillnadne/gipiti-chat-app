import type { PlanOffer } from "@/app/(auth)/manage-subscription/_lib/pick-offered-plan";

/** The only currency of a balance that can buy a plan (the server refuses the rest). */
const PURCHASE_CURRENCY_CODE = "RUB";

export const canBalanceBuyPlan = (currencyCode: string): boolean =>
  currencyCode === PURCHASE_CURRENCY_CODE;

/** The plan to offer, or null when this account cannot buy one. */
export const pickBuyableOffer = (
  offer: PlanOffer | null,
  currencyCode: string
): PlanOffer | null => (canBalanceBuyPlan(currencyCode) ? offer : null);
