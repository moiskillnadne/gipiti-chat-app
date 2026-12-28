import { isProductionDeployment } from "@/server/env";
import {
  deliverOpsAlertWithRetry,
  type OpsAlertChannel,
} from "./deliver-ops-alert";
import { formatOpsAlert } from "./format-ops-alert";
import type { OpsAlertDetails } from "./ops-alert";

export type OpsHeartbeatOutcome = OpsAlertChannel | "logged_only" | "failed";

/**
 * The calm proof that alerts reach the owner, sent the way an alert is but
 * not logged as one, and neither deduplicated nor counted toward any cap.
 */
export const sendOpsHeartbeat = async (
  details: OpsAlertDetails
): Promise<OpsHeartbeatOutcome> => {
  console.log("[ops-heartbeat]", details);

  if (!isProductionDeployment) {
    return "logged_only";
  }

  const channel = await deliverOpsAlertWithRetry(
    formatOpsAlert(
      {
        key: "ops-heartbeat",
        title: "Оповещения работают",
        message:
          "Еженедельная проверка: так же придёт сообщение о сбое с деньгами или кронами. Если в понедельник его нет, оповещения не доходят.",
        details,
      },
      { isLastThisHour: false }
    )
  );

  return channel ?? "failed";
};
