import type { PaymentIntent } from "@/server/db/schema";
import {
  checkPaymentStatusRateLimit,
  getRateLimitResetSeconds,
} from "@/server/http/rate-limit";
import {
  type BalanceSummary,
  getBalance,
} from "@/server/modules/billing/balance";
import {
  type PaymentFailureCode,
  toFailureCode,
} from "@/server/modules/payments/failure-code";
import { findIntentOfUser } from "@/server/modules/payments/queries/find-intent-of-user";
import {
  getSubscriptionSummary,
  type SubscriptionSummary,
} from "@/server/modules/subscription/get-subscription-summary";

export type PaymentIntentStatus = {
  intent: PaymentIntent;
  /** The stored status, except that a `pending` intent past its deadline reads `expired`. */
  status: PaymentIntent["status"];
  failureCode: PaymentFailureCode | null;
  /** Set only when `status` is `succeeded` and the intent is a subscription. */
  subscription: SubscriptionSummary | null;
  /** Set only when `status` is `succeeded`. */
  balance: BalanceSummary | null;
};

export type GetPaymentIntentStatusResult =
  | ({ result: "found" } & PaymentIntentStatus)
  | { result: "not_found" }
  | { result: "rate_limited"; retryAfterSeconds: number };

/**
 * The status of one of the caller's intents. Writes nothing: a `pending` row
 * past `expiresAt` is reported as `expired` and left as it is (the hourly
 * cron brings the stored status in line), so stored and computed `expired`
 * read alike. Rate limited by user id, fail-open. The subscription is the
 * account's latest one, which is the one a succeeded subscription intent made.
 */
export const getPaymentIntentStatus = async ({
  userId,
  intentId,
  now = new Date(),
}: {
  userId: string;
  intentId: string;
  now?: Date;
}): Promise<GetPaymentIntentStatusResult> => {
  const limit = await checkPaymentStatusRateLimit(userId);
  if (!limit.success) {
    return {
      result: "rate_limited",
      retryAfterSeconds: Math.max(1, getRateLimitResetSeconds(limit.reset)),
    };
  }

  const found = await findIntentOfUser({ userId, intentId });
  if (!found) {
    return { result: "not_found" };
  }

  const { intent } = found;
  const status =
    intent.status === "pending" && intent.expiresAt < now
      ? "expired"
      : intent.status;
  const isSucceeded = status === "succeeded";
  const [balance, subscription] = await Promise.all([
    isSucceeded ? getBalance(userId) : null,
    isSucceeded && intent.kind === "subscription"
      ? getSubscriptionSummary({ userId })
      : null,
  ]);

  return {
    result: "found",
    intent,
    status,
    failureCode: toFailureCode({ status, failureReason: intent.failureReason }),
    subscription,
    balance,
  };
};
