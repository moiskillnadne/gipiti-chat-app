import { DEFAULT_CURRENCY_CODE } from "@/lib/billing/constants";
import { type DatabaseExecutor, db } from "@/server/db/connection";
import {
  ensureBalance,
  resetSubscriptionPool,
} from "@/server/modules/billing/balance";
import { getActiveStatusSubscription } from "@/server/modules/billing/subscriptions";

/**
 * Move a user to the free state: no active subscription, an empty subscription
 * pool. The persistent top-up pool (including the welcome grant) is untouched.
 * No-ops if the user still has an active subscription. Inside a transaction,
 * pass it as `executor`.
 */
export async function assignFreePlan(
  userId: string,
  executor: DatabaseExecutor = db
): Promise<void> {
  const active = await getActiveStatusSubscription(userId, executor);
  if (active) {
    console.warn(
      `[assignFreePlan] user ${userId} has active subscription ${active.id}; skipping downgrade`
    );
    return;
  }

  await ensureBalance(userId, DEFAULT_CURRENCY_CODE, executor);
  await resetSubscriptionPool(
    { userId, amount: 0, type: "subscription_renewal" },
    executor
  );
}
