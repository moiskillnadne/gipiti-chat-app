import { withCron } from "@/server/cron/with-cron";
import { reconcileDiscounts } from "@/server/modules/subscription/discount/reconcile-discounts";

/** The provider calls stop at `DISCOUNTS_TIME_BUDGET_MS`, well before this. */
export const maxDuration = 300;

async function subscriptionDiscounts() {
  const result = await reconcileDiscounts();

  console.log("[Cron:SubscriptionDiscounts] Completed", result);

  return { ...result, timestamp: new Date().toISOString() };
}

export const GET = withCron({
  name: "subscription-discounts",
  run: subscriptionDiscounts,
});
