import type { UserSubscription } from "@/server/db/schema";
import { getSubscription } from "@/server/integrations/cloudpayments/cloudpayments";
import { scheduleOpsAlert } from "@/server/modules/alerts/send-ops-alert";

import { findDiscountOfUser } from "./find-discount";
import { canStillCharge, stopRecurrent } from "./recurrent-charges";

/**
 * After a cancel was written: a change of the amount for the discount may have
 * reached the provider between our stop and that write, and it brings the
 * recurrent back to life. Only for a subscription with a discount row, whatever
 * its status. Never throws: the cancel is done, a person hears of a failure.
 */
export const ensureDiscountedRecurrentStopped = async (
  userId: string,
  cancelledRows: UserSubscription[]
): Promise<void> => {
  let externalSubscriptionId: string | undefined;

  try {
    const discount = await findDiscountOfUser(userId);
    externalSubscriptionId =
      cancelledRows.find((row) => row.id === discount?.userSubscriptionId)
        ?.externalSubscriptionId ?? undefined;
    if (!externalSubscriptionId) {
      return;
    }

    const current = await getSubscription(externalSubscriptionId);
    if (!current.Success) {
      throw new Error("The recurrent was not read");
    }
    if (canStillCharge(current.Model)) {
      console.warn("[Subscription:Discount] recurrent alive after a cancel", {
        userId,
        externalSubscriptionId,
      });
      await stopRecurrent(externalSubscriptionId);
    }
  } catch (error) {
    console.error("[Subscription:Discount] cancel not re-checked", {
      userId,
      externalSubscriptionId,
      error,
    });
    scheduleOpsAlert({
      key: "discount-cancel-unchecked",
      dedupeId: externalSubscriptionId ?? userId,
      title: "Отмену подписки со скидкой не удалось перепроверить",
      message:
        "Речь о деньгах: проверьте в кабинете CloudPayments, что автосписание отменённой подписки отключено.",
      details: { userId, recurrentId: externalSubscriptionId },
    });
  }
};
