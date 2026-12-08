import { withLoginRedirect } from "@/app/subscription/_lib/with-login-redirect";
import { createServerCaller } from "@/server/api/_kit/server-caller";
import { getMinorUnits } from "@/server/modules/billing/currencies";
import { type PlanOffer, pickOfferedPlan } from "./pick-offered-plan";

export type PurchasePageData = {
  /** What the plan card offers, or null when no plan can be bought. */
  offer: PlanOffer | null;
  /** The exponent of the offer's currency, to format its price. */
  minorUnits: number;
};

/**
 * What the purchase page reads from `/api/v1`: the plans this caller may buy
 * (`GET /plans`, in this process, as the cookie's user). The page uses it
 * instead of the seed catalogue and the session's `isTester`, which can be
 * stale.
 */
export const loadPurchasePageData = (): Promise<PurchasePageData> => {
  const api = createServerCaller();

  return withLoginRedirect(async () => {
    const { items } = await api.plans.list();
    const offer = pickOfferedPlan(items);
    const minorUnits = offer
      ? await getMinorUnits(offer.price.currencyCode)
      : 2;

    return { offer, minorUnits };
  });
};
