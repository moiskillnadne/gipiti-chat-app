import { withCron } from "@/server/cron/with-cron";
import { closeCancelledSubscriptions } from "@/server/modules/subscription/close-cancelled-subscriptions";
import { closeSupersededSubscriptions } from "@/server/modules/subscription/close-superseded-subscriptions";

/** The provider calls stop at `SUPERSEDED_TIME_BUDGET_MS`, well before this. */
export const maxDuration = 300;

async function cleanupCancelled() {
  const now = new Date();

  console.log(
    "[Cron:CleanupCancelled] Checking for expired cancelled subscriptions"
  );

  const cancelled = await closeCancelledSubscriptions(now);
  const superseded = await closeSupersededSubscriptions();
  const { cleaned } = cancelled;
  const failedCount = cancelled.failedCount + superseded.failedCount;

  console.log(
    `[Cron:CleanupCancelled] Cleanup completed: ${cleaned} users downgraded to free plan after cancellation period ended, ${superseded.closed} replaced subscriptions closed, ${failedCount} failed`
  );

  return {
    cleaned,
    failedCount,
    timestamp: now.toISOString(),
    message: `Downgraded ${cleaned} expired cancelled subscriptions to free plan.`,
  };
}

export const GET = withCron({
  name: "cleanup-cancelled",
  run: cleanupCancelled,
});
