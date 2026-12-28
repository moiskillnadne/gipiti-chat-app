import { CronFailureError, withCron } from "@/server/cron/with-cron";
import {
  alertIfFxRateStale,
  refreshFxRates,
} from "@/server/modules/billing/fx";

/**
 * Refresh cached USD→currency FX rates. Scheduled hourly. On failure the last
 * cached rates remain authoritative, so billing keeps working off the most
 * recent successful fetch, and the run answers 500 and alerts.
 */
const refreshRates = async (): Promise<object> => {
  const result = await refreshFxRates();
  await alertIfFxRateStale(new Date(), result.rejected);

  if (result.failed) {
    throw new CronFailureError(result.failureReason ?? "unknown", {
      reason: result.failureReason,
      updated: result.updated,
    });
  }

  return {
    updated: result.updated,
    failed: false,
    timestamp: new Date().toISOString(),
  };
};

export const GET = withCron({
  name: "refresh-fx-rates",
  failureMessage: "FX refresh failed",
  run: refreshRates,
});
