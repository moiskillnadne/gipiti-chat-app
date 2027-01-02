import { unstable_rethrow } from "next/navigation";
import { DEFAULT_CURRENCY_CODE } from "@/lib/billing/constants";
import { calculateReferralBonus } from "@/lib/billing/referral-bonus";
import { createServerCaller } from "@/server/api/_kit/server-caller";
import { withLoginRedirect } from "@/server/http/with-login-redirect";
import { getMinorUnits } from "@/server/modules/billing/currencies";
import { checkSubscriptionAltPaymentsFlag } from "./check-subscription-alt-payments-flag";
import { type PlanOffer, pickOfferedPlan } from "./pick-offered-plan";

export type PurchasePageData = {
  /** What the plan card offers, or null when no plan can be bought. */
  offer: PlanOffer | null;
  /** The exponent of the offer's currency, to format its price. */
  minorUnits: number;
  /** The invited friend's bonus for this plan; 0 when none is due. */
  bonusMinor: number;
  /** Whether the widget may offer SBP and T-Pay beside cards. */
  hasAlternativePaymentMethods: boolean;
};

/** Never throws for a failed read: the page then sells the plan as usual. */
const readIsBonusAhead = async (
  api: ReturnType<typeof createServerCaller>
): Promise<boolean> => {
  try {
    const { firstPaymentBonus } = await api.me.get();

    return Boolean(firstPaymentBonus);
  } catch (error) {
    unstable_rethrow(error);
    console.error("[referral] Could not read the bonus for a plan", error);

    return false;
  }
};

/** The invited friend's bonus for this plan; rubles only. */
const computeBonusMinor = (
  isBonusAhead: boolean,
  offer: PlanOffer | null
): number =>
  isBonusAhead && offer?.price.currencyCode === DEFAULT_CURRENCY_CODE
    ? calculateReferralBonus(offer.price.amountMinor)
    : 0;

/**
 * What the purchase page reads from `/api/v1`: the plans this caller may buy
 * (`GET /plans`, in this process, as the cookie's user). The page uses it
 * instead of the seed catalogue and the session's `isTester`, which can be
 * stale.
 */
export const loadPurchasePageData = (): Promise<PurchasePageData> => {
  const api = createServerCaller();

  return withLoginRedirect(async () => {
    const [{ items }, isBonusAhead, hasAlternativePaymentMethods] =
      await Promise.all([
        api.plans.list(),
        readIsBonusAhead(api),
        checkSubscriptionAltPaymentsFlag(),
      ]);
    const offer = pickOfferedPlan(items);
    const minorUnits = offer
      ? await getMinorUnits(offer.price.currencyCode)
      : 2;
    const bonusMinor = computeBonusMinor(isBonusAhead, offer);

    return { offer, minorUnits, bonusMinor, hasAlternativePaymentMethods };
  });
};
