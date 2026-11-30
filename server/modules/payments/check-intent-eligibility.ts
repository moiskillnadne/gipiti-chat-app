import { DEFAULT_CURRENCY_CODE } from "@/lib/billing/constants";
import type { Subscription, User } from "@/server/db/schema";
import { getBalance } from "@/server/modules/billing/balance";
import { getMinorUnits } from "@/server/modules/billing/currencies";
import {
  getSubscriptionByCode,
  priceForCurrency,
} from "@/server/modules/billing/subscriptions";
import { isSubscriptionPurchaseAllowed } from "@/server/modules/billing/tester-plans";
import { getTopupBounds } from "@/server/modules/billing/topup-bounds";
import type { PaymentIntentRequest } from "@/server/modules/payments/decide-replay";
import { getLatestSubscription } from "@/server/modules/subscription/get-latest-subscription";
import { deriveSubscriptionUiState } from "@/server/modules/subscription/subscription-state";

type MoneyBound = { amountMinor: number; currencyCode: string };

export type IntentEligibility =
  | {
      status: "eligible";
      kind: "subscription";
      plan: Subscription;
      amountMinor: number;
      currencyCode: string;
    }
  | {
      status: "eligible";
      kind: "topup";
      amountMinor: number;
      currencyCode: string;
    }
  /** Unknown, inactive, tester-only for a non-tester, or without a RUB price. */
  | { status: "invalid_plan" }
  /** The account has a subscription that is `active` or `cancelled` with time left. */
  | { status: "already_subscribed" }
  /** The flag is off for the user, or the balance is not in RUB. */
  | { status: "topup_unavailable" }
  /** A top-up needs a subscription whose state is not `none`. */
  | { status: "subscription_required" }
  | { status: "invalid_amount"; min: MoneyBound; max: MoneyBound };

type EligibilityInput = {
  user: User;
  request: PaymentIntentRequest;
  /** The `isTopupEnabled` flag, evaluated for this user. */
  isTopupEnabled: boolean;
};

/** Whether the user's latest subscription still holds (see `GET /me/subscription`). */
export const holdsSubscription = async (userId: string): Promise<boolean> => {
  const latest = await getLatestSubscription(userId);
  const state = deriveSubscriptionUiState({
    subscription: latest?.subscription ?? null,
    plan: null,
  });

  return state === "active" || state === "cancelled";
};

const checkSubscriptionEligibility = async ({
  user,
  planCode,
}: {
  user: User;
  planCode: string;
}): Promise<IntentEligibility> => {
  const plan = await getSubscriptionByCode(planCode);

  // One answer for an unknown, an inactive and a tester-only plan: a hidden
  // plan must not be confirmed to exist.
  if (
    !plan?.isActive ||
    !isSubscriptionPurchaseAllowed({ code: plan.code, isTester: user.isTester })
  ) {
    return { status: "invalid_plan" };
  }

  const amountMinor = await priceForCurrency(plan.id, DEFAULT_CURRENCY_CODE);
  if (amountMinor === null) {
    return { status: "invalid_plan" };
  }
  // The pay webhook prices a plan in the balance's currency and refuses it
  // after the card was charged; a missing balance is RUB, as for a top-up.
  const balance = await getBalance(user.id);
  if (balance && balance.currencyCode !== DEFAULT_CURRENCY_CODE) {
    return { status: "invalid_plan" };
  }
  if (await holdsSubscription(user.id)) {
    return { status: "already_subscribed" };
  }

  return {
    status: "eligible",
    kind: "subscription",
    plan,
    amountMinor,
    currencyCode: DEFAULT_CURRENCY_CODE,
  };
};

const checkTopupEligibility = async ({
  user,
  amountMinor,
  isTopupEnabled,
}: {
  user: User;
  amountMinor: number;
  isTopupEnabled: boolean;
}): Promise<IntentEligibility> => {
  if (!isTopupEnabled) {
    return { status: "topup_unavailable" };
  }

  const [balance, minorUnits, latest] = await Promise.all([
    getBalance(user.id),
    getMinorUnits(DEFAULT_CURRENCY_CODE),
    getLatestSubscription(user.id),
  ]);
  const bounds = getTopupBounds({
    isTester: user.isTester,
    minorUnits,
    balanceCurrencyCode: balance?.currencyCode ?? null,
  });
  if (!bounds) {
    return { status: "topup_unavailable" };
  }

  // The same derivation as `GET /me/subscription`: `none` is no subscription,
  // or one that has ended.
  const state = deriveSubscriptionUiState({
    subscription: latest?.subscription ?? null,
    plan: null,
  });
  if (state === "none") {
    return { status: "subscription_required" };
  }

  const isWholeMajorUnits = amountMinor % 10 ** minorUnits === 0;
  const isInBounds =
    amountMinor >= bounds.minMinor && amountMinor <= bounds.maxMinor;
  if (!(Number.isInteger(amountMinor) && isWholeMajorUnits && isInBounds)) {
    return {
      status: "invalid_amount",
      min: { amountMinor: bounds.minMinor, currencyCode: bounds.currencyCode },
      max: { amountMinor: bounds.maxMinor, currencyCode: bounds.currencyCode },
    };
  }

  return {
    status: "eligible",
    kind: "topup",
    amountMinor,
    currencyCode: bounds.currencyCode,
  };
};

/**
 * Whether the user may be given an intent for this request, read from the
 * database (the session's copy of the tester flag can be stale). The order is
 * the order of the contract's description: for a subscription, the plan, then
 * an existing subscription; for a top-up, availability, then the subscription,
 * then the amount. The amount for a subscription is the catalog price, never
 * the client's.
 */
export const checkIntentEligibility = ({
  user,
  request,
  isTopupEnabled,
}: EligibilityInput): Promise<IntentEligibility> =>
  request.kind === "subscription"
    ? checkSubscriptionEligibility({ user, planCode: request.planCode })
    : checkTopupEligibility({
        user,
        amountMinor: request.amountMinor,
        isTopupEnabled,
      });
