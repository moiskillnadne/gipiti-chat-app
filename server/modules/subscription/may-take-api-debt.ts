import type { UserSubscription } from "@/server/db/schema";
import { getLatestSubscription } from "@/server/modules/subscription/get-latest-subscription";
import { deriveSubscriptionUiState } from "@/server/modules/subscription/subscription-state";

/**
 * How long past the end of a paid period an account may still take API debt.
 * A CloudPayments-recurring row whose webhooks never arrive stays `active`
 * forever, so "holds a subscription" alone would be a permanent credit line.
 */
export const API_DEBT_GRACE_MS = 3 * 24 * 60 * 60 * 1000;

/**
 * Pure rule: the subscription holds (state `active`, or `cancelled` with the
 * paid period still running, as `GET /me/subscription` says) and its period
 * ended less than `API_DEBT_GRACE_MS` ago.
 */
export const isEntitledToApiDebt = ({
  subscription,
  now = new Date(),
}: {
  subscription: UserSubscription | null;
  now?: Date;
}): boolean => {
  const state = deriveSubscriptionUiState({ subscription, plan: null, now });
  if (!subscription || (state !== "active" && state !== "cancelled")) {
    return false;
  }

  return (
    subscription.currentPeriodEnd.getTime() + API_DEBT_GRACE_MS > now.getTime()
  );
};

/** Reads the account's latest subscription and applies `isEntitledToApiDebt`. */
export const mayTakeApiDebt = async (
  userId: string,
  now: Date = new Date()
): Promise<boolean> => {
  const latest = await getLatestSubscription(userId);

  return isEntitledToApiDebt({
    subscription: latest?.subscription ?? null,
    now,
  });
};
