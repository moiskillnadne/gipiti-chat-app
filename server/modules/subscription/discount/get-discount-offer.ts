import { eq } from "drizzle-orm";
import { db } from "@/server/db/connection";
import { subscription } from "@/server/db/schema";
import { calculateNextBillingDate } from "@/server/modules/subscription/billing-periods";

import { DISCOUNT_TOTAL_CHARGES } from "./discount-rules";
import { findDiscountOfUser } from "./find-discount";
import { readDiscountTerms } from "./read-discount-terms";

export type DiscountOffer = {
  currencyCode: string;
  discountedPriceMinor: number;
  fullPriceMinor: number;
  totalCharges: number;
  /** When each discounted charge is due, the first one first. */
  chargeDates: Date[];
  /** The first charge at the full price again. */
  fullPriceDate: Date;
};

/** The discount a cancelling user may be offered, or null. */
export const getDiscountOffer = async (
  userId: string,
  now: Date = new Date()
): Promise<DiscountOffer | null> => {
  if (await findDiscountOfUser(userId)) {
    return null;
  }

  const terms = await readDiscountTerms(userId, now, db);
  const firstCharge = terms?.row.nextBillingDate;
  if (!(terms && firstCharge)) {
    return null;
  }

  const [plan] = await db
    .select()
    .from(subscription)
    .where(eq(subscription.id, terms.row.subscriptionId))
    .limit(1);
  if (!plan) {
    return null;
  }

  // Counted from the first date, so a short month does not shift the later ones.
  const dateAfter = (periods: number): Date =>
    periods === 0
      ? firstCharge
      : calculateNextBillingDate(
          firstCharge,
          plan.billingPeriod,
          plan.billingPeriodCount * periods
        );

  return {
    currencyCode: terms.row.currencyCode,
    discountedPriceMinor: terms.discountedPriceMinor,
    fullPriceMinor: terms.fullPriceMinor,
    totalCharges: DISCOUNT_TOTAL_CHARGES,
    chargeDates: Array.from({ length: DISCOUNT_TOTAL_CHARGES }, (_, index) =>
      dateAfter(index)
    ),
    fullPriceDate: dateAfter(DISCOUNT_TOTAL_CHARGES),
  };
};
