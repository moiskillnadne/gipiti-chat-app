import { waitUntil } from "@vercel/functions";

import { isProductionDeployment } from "@/server/env";
import { deliverOpsAlert, type OpsAlertChannel } from "./deliver-ops-alert";
import { formatOpsAlert, toSafeDetails } from "./format-ops-alert";
import type { OpsAlert } from "./ops-alert";
import { takeAlertSlot } from "./ops-alert-limiter";

/** How long to wait before the one retry of a delivery. */
export const DELIVERY_RETRY_DELAY_MS = 1000;

export type OpsAlertOutcome =
  | OpsAlertChannel
  /** Not the production deployment: the log line is all there is. */
  | "logged_only"
  /** Already sent within the hour, or past the hourly cap. */
  | "suppressed"
  | "failed";

/**
 * Tells the owner that something with money or a cron broke. Always writes one
 * `[ops-alert]` log line; on production also sends a message, trying twice. A
 * message that could not be sent gives its hourly claim back, so the next
 * occurrence tries again. Never throws; meant to run in the background.
 */
export const sendOpsAlert = async (
  alert: OpsAlert
): Promise<OpsAlertOutcome> => {
  try {
    console.error("[ops-alert]", {
      key: alert.key,
      title: alert.title,
      dedupeId: alert.dedupeId,
      ...toSafeDetails(alert.details),
    });

    if (!isProductionDeployment) {
      return "logged_only";
    }

    const slot = await takeAlertSlot(alert);
    if (!slot.isAllowed) {
      return "suppressed";
    }

    const content = formatOpsAlert(alert, slot);
    let channel = await deliverOpsAlert(content);
    if (!channel) {
      await new Promise((resolve) =>
        setTimeout(resolve, DELIVERY_RETRY_DELAY_MS)
      );
      channel = await deliverOpsAlert(content);
    }
    if (channel) {
      return channel;
    }

    await slot.release();
    console.error("[ops-alert] not delivered", {
      key: alert.key,
      title: alert.title,
      dedupeId: alert.dedupeId,
      ...toSafeDetails(alert.details),
    });

    return "failed";
  } catch (error) {
    console.error("[ops-alert] could not send", {
      key: alert.key,
      errorName: error instanceof Error ? error.name : "unknown",
    });
    return "failed";
  }
};

/**
 * `sendOpsAlert` without making anyone wait: the answer goes out at once and
 * the platform keeps the function alive until the alert is sent. Unlike Next's
 * `after()` it works outside a request scope and in `server/modules/`.
 */
export const scheduleOpsAlert = (alert: OpsAlert): void => {
  const sending = sendOpsAlert(alert);

  try {
    waitUntil(sending);
  } catch (error) {
    console.error("[ops-alert] could not schedule", {
      key: alert.key,
      errorName: error instanceof Error ? error.name : "unknown",
    });
  }
};
