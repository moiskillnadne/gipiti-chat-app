import { eq } from "drizzle-orm";
import { db } from "@/server/db/connection";
import { userSubscription } from "@/server/db/schema";
import { priceForCurrency } from "@/server/modules/billing/subscriptions";

import { findDiscountOfSubscription } from "./find-discount";
import { readDiscountSchedule } from "./get-discount-offer";

export type SubscriptionDiscountView = {
  /** `pending`: the provider has not confirmed which amount it will charge. */
  status: "pending" | "active";
  currencyCode: string;
  discountedPriceMinor: number;
  fullPriceMinor: number;
  totalCharges: number;
  chargesLeft: number;
  /** When each charge that is left is due, the next one first. */
  chargeDates: Date[];
  /** The first charge at the full price again. */
  fullPriceDate: Date;
};

/**
 * The discount still ahead of one subscription row. Null when it has none, when
 * no discounted charge is left (`restoring`, `finished`) or when the row is
 * closed. A cancelled subscription counts from its period end, where a resume
 * starts.
 */
export const getSubscriptionDiscount = async (
  userSubscriptionId: string
): Promise<SubscriptionDiscountView | null> => {
  const discount = await findDiscountOfSubscription(userSubscriptionId);
  if (discount?.status !== "pending" && discount?.status !== "active") {
    return null;
  }
  const chargesLeft = discount.totalCharges - discount.usedCharges;
  if (chargesLeft <= 0) {
    return null;
  }

  const [row] = await db
    .select()
    .from(userSubscription)
    .where(eq(userSubscription.id, userSubscriptionId))
    .limit(1);
  if (!row || row.status === "cancelled" || row.status === "expired") {
    return null;
  }

  const fullPriceMinor = await priceForCurrency(
    row.subscriptionId,
    row.currencyCode
  );
  if (fullPriceMinor === null) {
    return null;
  }

  const schedule = await readDiscountSchedule({
    planId: row.subscriptionId,
    firstCharge: row.cancelAtPeriodEnd
      ? row.currentPeriodEnd
      : (row.nextBillingDate ?? row.currentPeriodEnd),
    chargeCount: chargesLeft,
  });
  if (!schedule) {
    return null;
  }

  return {
    status: discount.status,
    currencyCode: row.currencyCode,
    discountedPriceMinor: discount.discountedPriceMinor,
    fullPriceMinor,
    totalCharges: discount.totalCharges,
    chargesLeft,
    ...schedule,
  };
};
