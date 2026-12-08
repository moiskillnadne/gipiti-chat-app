import type { Subscription, UserSubscription } from "@/server/db/schema";

export type LogSafeUserSubscription = Pick<
  UserSubscription,
  | "id"
  | "userId"
  | "subscriptionId"
  | "status"
  | "externalSubscriptionId"
  | "currentPeriodEnd"
  | "nextBillingDate"
  | "cancelAtPeriodEnd"
> & {
  hasCardToken: boolean;
};

export type LogSafePlan = Pick<Subscription, "id" | "code" | "isActive">;

/**
 * What may be logged from a `UserSubscription` row. The row holds the card
 * token used for recurring charges (`cardToken`) and the card mask, so it is
 * never logged whole; whether a token is stored is all a log needs to say.
 */
export const toLogSafeUserSubscription = (
  row: UserSubscription | null
): LogSafeUserSubscription | null => {
  if (row === null) {
    return null;
  }

  return {
    id: row.id,
    userId: row.userId,
    subscriptionId: row.subscriptionId,
    status: row.status,
    externalSubscriptionId: row.externalSubscriptionId,
    currentPeriodEnd: row.currentPeriodEnd,
    nextBillingDate: row.nextBillingDate,
    cancelAtPeriodEnd: row.cancelAtPeriodEnd,
    hasCardToken: row.cardToken !== null,
  };
};

/**
 * What a log needs from a catalog `Subscription` row. The row has no personal
 * data today; naming the fields keeps a column added later out of the logs.
 */
export const toLogSafePlan = (row: Subscription | null): LogSafePlan | null => {
  if (row === null) {
    return null;
  }

  return { id: row.id, code: row.code, isActive: row.isActive };
};
