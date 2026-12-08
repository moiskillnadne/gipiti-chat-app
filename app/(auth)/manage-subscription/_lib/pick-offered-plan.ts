import type { MoneyDto, PlanDto } from "@/client/shared/api/types";

/** The only currency a subscription is charged in through the widget. */
const OFFER_CURRENCY_CODE = "RUB";

/** Shortest first; a period the page does not know sorts last. */
const BILLING_PERIOD_ORDER: readonly string[] = [
  "daily",
  "weekly",
  "monthly",
  "annual",
];

export type PlanOffer = {
  code: string;
  displayName: string;
  billingPeriod: string;
  billingPeriodCount: number;
  /** The RUB price of one billing period. */
  price: MoneyDto;
};

const periodRank = (billingPeriod: string): number => {
  const index = BILLING_PERIOD_ORDER.indexOf(billingPeriod);

  return index === -1 ? BILLING_PERIOD_ORDER.length : index;
};

const toOffer = (plan: PlanDto): PlanOffer | null => {
  const price = plan.prices.find(
    ({ currencyCode }) => currencyCode === OFFER_CURRENCY_CODE
  );
  if (!price) {
    return null;
  }

  return {
    code: plan.code,
    displayName: plan.displayName,
    billingPeriod: plan.billingPeriod,
    billingPeriodCount: plan.billingPeriodCount,
    price,
  };
};

/** Shorter period first, then fewer periods per charge, then the lower price. */
const compareOffers = (first: PlanOffer, second: PlanOffer): number =>
  periodRank(first.billingPeriod) - periodRank(second.billingPeriod) ||
  first.billingPeriodCount - second.billingPeriodCount ||
  first.price.amountMinor - second.price.amountMinor;

/**
 * Which plan the purchase page offers, out of what `GET /plans` returns for
 * this caller (it already leaves out what the caller may not buy, so a tester
 * and a regular user are told apart there, not here).
 *
 * The page has one plan card. A regular user is returned one plan, and that
 * is the card. A tester is returned the tester plan as well, and sees it
 * (it has the shortest period); the choice does not name a plan code.
 * Plans with no RUB price cannot be bought through the widget and are
 * skipped. `null` when nothing can be offered.
 */
export const pickOfferedPlan = (
  plans: readonly PlanDto[]
): PlanOffer | null => {
  const offers = plans
    .map(toOffer)
    .filter((offer): offer is PlanOffer => offer !== null)
    .sort(compareOffers);

  return offers[0] ?? null;
};
