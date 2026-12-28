import { withCron } from "@/server/cron/with-cron";
import { processEndedPeriods } from "@/server/modules/subscription/process-ended-periods";

async function resetQuotas() {
  const now = new Date();

  console.log("[Cron:ResetQuotas] Starting non-recurring subscription renewal");

  const { renewed, expired, balancesReset, failedCount } =
    await processEndedPeriods(now);

  console.log(
    `[Cron:ResetQuotas] Completed: ${renewed} subscriptions renewed, ${expired} expired, ${balancesReset} balances reset, ${failedCount} failed`
  );

  return {
    renewed,
    expired,
    balancesReset,
    failedCount,
    timestamp: now.toISOString(),
    message: `Renewed ${renewed} subscriptions, expired ${expired}, reset ${balancesReset} balances.`,
  };
}

export const GET = withCron({ name: "reset-quotas", run: resetQuotas });
