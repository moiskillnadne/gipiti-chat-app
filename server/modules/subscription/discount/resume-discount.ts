import { minorToMajorUnits } from "@/lib/billing/money";
import type {
  SubscriptionDiscount,
  UserSubscription,
} from "@/server/db/schema";
import { scheduleOpsAlert } from "@/server/modules/alerts/send-ops-alert";

import { changeRecurrentAmount } from "./change-recurrent-amount";
import { findDiscountOfUser } from "./find-discount";
import { underUserLock } from "./under-user-lock";
import {
  activatePendingDiscount,
  bumpAttempt,
  setDiscountStatus,
} from "./write-discount";

export type ResumePrice = {
  /** What the resumed recurrent has to charge. */
  amountMinor: number;
  /**
   * The amounts, in major units, that a recurrent made by an earlier create
   * without an answer may have: both prices once the user has a discount row.
   */
  possibleAmounts: number[];
  /**
   * Call once the row points at the recurrent, with what it charges. Never
   * throws: the resume has happened.
   */
  settle: (externalSubscriptionId: string, amount: number) => Promise<void>;
};

/** Whether the row's subscription still has discounted charges to come. */
const hasChargesLeft = (
  discount: SubscriptionDiscount | null,
  rowId: string
): boolean =>
  discount !== null &&
  discount.userSubscriptionId === rowId &&
  (discount.status === "pending" || discount.status === "active") &&
  discount.usedCharges < discount.totalCharges;

/**
 * Bring a recurrent with the wrong amount to the right one. The status is
 * written first, so that the cron finishes the job if this does not.
 */
const correctAmount = async ({
  discount,
  row,
  externalSubscriptionId,
  amountMinor,
  isDiscounted,
}: {
  discount: SubscriptionDiscount;
  row: UserSubscription;
  externalSubscriptionId: string;
  amountMinor: number;
  isDiscounted: boolean;
}): Promise<void> => {
  const isOwnRow = discount.userSubscriptionId === row.id;
  if (isOwnRow) {
    await setDiscountStatus(discount, isDiscounted ? "pending" : "restoring");
  }

  const result = await changeRecurrentAmount({
    userId: row.userId,
    userSubscriptionId: row.id,
    externalSubscriptionId,
    amountMinor,
  });

  if (result !== "applied") {
    // The cron looks only at the row the discount hangs on.
    if (!isOwnRow) {
      throw new Error(`Recurrent amount not changed: ${result}`);
    }
    return;
  }
  if (isDiscounted) {
    await activatePendingDiscount(row.userId, discount.id);
  }
};

const returnToFullPrice = async (
  row: UserSubscription,
  externalSubscriptionId: string,
  fullPriceMinor: number
): Promise<void> => {
  const result = await changeRecurrentAmount({
    userId: row.userId,
    userSubscriptionId: row.id,
    externalSubscriptionId,
    amountMinor: fullPriceMinor,
  });
  if (result !== "applied") {
    throw new Error(`Full amount not set without a discount: ${result}`);
  }
};

/**
 * Read the discount and, when the resume is going to use it, claim the row
 * under the lock: an accept or the cron that read it earlier must not delete it
 * while a recurrent with the discounted price is being made.
 */
const claimForResume = async (
  row: UserSubscription
): Promise<SubscriptionDiscount | null> =>
  await underUserLock(row.userId, async (tx) => {
    const discount = await findDiscountOfUser(row.userId, tx);

    return discount && hasChargesLeft(discount, row.id)
      ? await bumpAttempt(discount, new Date(), tx)
      : discount;
  });

export const readResumePrice = async ({
  row,
  fullPriceMinor,
  minorUnits,
}: {
  row: UserSubscription;
  fullPriceMinor: number;
  minorUnits: number;
}): Promise<ResumePrice> => {
  const discount = await claimForResume(row);
  const isDiscounted = hasChargesLeft(discount, row.id);
  const amountMinor =
    discount && isDiscounted ? discount.discountedPriceMinor : fullPriceMinor;
  const toMajor = (minor: number): number =>
    minorToMajorUnits(minor, minorUnits);

  return {
    amountMinor,
    possibleAmounts: discount
      ? [toMajor(fullPriceMinor), toMajor(discount.discountedPriceMinor)]
      : [toMajor(fullPriceMinor)],
    settle: async (externalSubscriptionId, amount) => {
      if (!discount) {
        return;
      }

      try {
        if (amount !== toMajor(amountMinor)) {
          await correctAmount({
            discount,
            row,
            externalSubscriptionId,
            amountMinor,
            isDiscounted,
          });
        } else if (isDiscounted) {
          await activatePendingDiscount(row.userId, discount.id);
        }
        // With no row, `check` and `pay` would decline the discounted charge.
        if (isDiscounted && !(await findDiscountOfUser(row.userId))) {
          await returnToFullPrice(row, externalSubscriptionId, fullPriceMinor);
        }
      } catch (error) {
        console.error("[Subscription:Discount] resume not settled", {
          userId: row.userId,
          externalSubscriptionId,
          error,
        });
        scheduleOpsAlert({
          key: "discount-resume-unsettled",
          dedupeId: externalSubscriptionId,
          title: "Возобновление подписки со скидкой: проверьте сумму списания",
          message:
            "Речь о деньгах: проверьте в кабинете CloudPayments сумму автосписания этого пользователя.",
          details: { userId: row.userId, recurrentId: externalSubscriptionId },
        });
      }
    },
  };
};
