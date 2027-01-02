import { eq } from "drizzle-orm";
import { db } from "@/server/db/connection";
import {
  type SubscriptionDiscountStatus,
  userSubscription,
} from "@/server/db/schema";
import { priceForCurrency } from "@/server/modules/billing/subscriptions";

import { findDiscountOfSubscription } from "./find-discount";

export type SubscriptionDiscountView = {
  status: Exclude<SubscriptionDiscountStatus, "finished">;
  currencyCode: string;
  discountedPriceMinor: number;
  fullPriceMinor: number;
  totalCharges: number;
  chargesLeft: number;
};

/**
 * The discount of one subscription row. Null when it has none, when the
 * discount is finished or when the row is closed.
 */
export const getSubscriptionDiscount = async (
  userSubscriptionId: string
): Promise<SubscriptionDiscountView | null> => {
  const discount = await findDiscountOfSubscription(userSubscriptionId);
  if (!discount || discount.status === "finished") {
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

  return {
    status: discount.status,
    currencyCode: row.currencyCode,
    discountedPriceMinor: discount.discountedPriceMinor,
    fullPriceMinor,
    totalCharges: discount.totalCharges,
    chargesLeft: discount.totalCharges - discount.usedCharges,
  };
};
