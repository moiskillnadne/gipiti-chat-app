import { CronFailureError, withCron } from "@/server/cron/with-cron";
import { describeErrorSafely } from "@/server/modules/alerts/describe-error-safely";
import type { OpsAlertDetails } from "@/server/modules/alerts/ops-alert";
import { sendOpsHeartbeat } from "@/server/modules/alerts/send-ops-heartbeat";
import { getLatestStoredRate } from "@/server/modules/billing/fx";

/** The stored ruble rate and its age; empty when it cannot be read. */
const readRateFacts = async (): Promise<OpsAlertDetails> => {
  try {
    const stored = await getLatestStoredRate("RUB");
    if (!stored) {
      return { rubRate: "нет в базе" };
    }

    return {
      rubRate: stored.rate,
      rubRateAgeHours: Math.floor(
        (Date.now() - stored.fetchedAt.getTime()) / 3_600_000
      ),
    };
  } catch (error) {
    // The message matters more than its numbers.
    console.warn("[ops-heartbeat] rate not read", describeErrorSafely(error));
    return {};
  }
};

/**
 * Weekly message that shows the alert channel is alive. A message that cannot
 * be delivered fails the run, so that Vercel shows it.
 */
const sendHeartbeat = async (): Promise<object> => {
  const outcome = await sendOpsHeartbeat(await readRateFacts());

  if (outcome === "failed") {
    throw new CronFailureError("heartbeat_not_delivered");
  }

  return { outcome };
};

export const GET = withCron({
  name: "ops-heartbeat",
  failureMessage: "Heartbeat was not delivered",
  run: sendHeartbeat,
});
