import { eq } from "drizzle-orm";
import { DEFAULT_CURRENCY_CODE } from "@/lib/billing/constants";
import type { DatabaseExecutor } from "@/server/db/connection";
import { balance, type UserSubscription } from "@/server/db/schema";
import {
  getActiveStatusSubscription,
  priceForCurrency,
} from "@/server/modules/billing/subscriptions";
import { isAccountDeleted } from "@/server/modules/users/queries/is-account-deleted";

import { discountedPriceMinor } from "./discount-rules";

export type DiscountTerms = {
  /** The subscription the discount would hang on; it has a recurrent. */
  row: UserSubscription & { externalSubscriptionId: string };
  fullPriceMinor: number;
  discountedPriceMinor: number;
};

const hasRecurrent = (row: UserSubscription): row is DiscountTerms["row"] =>
  row.externalSubscriptionId !== null;

/** A live subscription whose next renewal is still ahead and not cancelled. */
const isRenewing = (row: UserSubscription, now: Date): boolean =>
  !row.cancelAtPeriodEnd &&
  row.currentPeriodEnd > now &&
  row.nextBillingDate !== null &&
  row.nextBillingDate > now;

/**
 * What a discount would be for this user right now, or null when there is
 * nothing to discount. Whether the account has had its one discount already is
 * the caller's question.
 */
export const readDiscountTerms = async (
  userId: string,
  now: Date,
  executor: DatabaseExecutor
): Promise<DiscountTerms | null> => {
  const row = await getActiveStatusSubscription(userId, executor);

  if (
    !(row && hasRecurrent(row) && isRenewing(row, now)) ||
    row.currencyCode !== DEFAULT_CURRENCY_CODE ||
    (await isAccountDeleted(userId, executor))
  ) {
    return null;
  }

  const [wallet] = await executor
    .select({ currencyCode: balance.currencyCode })
    .from(balance)
    .where(eq(balance.userId, userId))
    .limit(1);

  if (wallet?.currencyCode !== DEFAULT_CURRENCY_CODE) {
    return null;
  }

  const fullPriceMinor = await priceForCurrency(
    row.subscriptionId,
    DEFAULT_CURRENCY_CODE,
    executor
  );
  const price =
    fullPriceMinor === null ? null : discountedPriceMinor(fullPriceMinor);

  return fullPriceMinor === null || price === null
    ? null
    : { row, fullPriceMinor, discountedPriceMinor: price };
};
