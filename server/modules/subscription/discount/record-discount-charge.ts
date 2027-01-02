/**
 * Writing what a subscription charge means for the discount. Both run inside
 * the charge's transaction, under `lockSubscriptionOfUser`, so a charge is
 * counted with the pool it filled and only once.
 */
import { and, eq } from "drizzle-orm";
import type { DatabaseExecutor } from "@/server/db/connection";
import {
  type SubscriptionDiscount,
  subscriptionDiscount,
  type Transaction,
  transaction,
  type UserSubscription,
} from "@/server/db/schema";
import { RECURRENT_RESET_DEDUP_WINDOW_MS } from "@/server/modules/subscription/charge-dates";

import { countCharge, uncountCharge } from "./discount-rules";
import { findDiscountOfSubscription } from "./find-discount";

const writeCounter = async (
  discount: SubscriptionDiscount,
  { status, usedCharges }: Pick<SubscriptionDiscount, "status" | "usedCharges">,
  executor: DatabaseExecutor
): Promise<void> => {
  await executor
    .update(subscriptionDiscount)
    .set({ status, usedCharges, updatedAt: new Date() })
    .where(
      and(
        eq(subscriptionDiscount.id, discount.id),
        eq(subscriptionDiscount.status, discount.status)
      )
    );
};

const count = async (
  discount: SubscriptionDiscount,
  executor: DatabaseExecutor
): Promise<{ isBeyond: boolean }> => {
  const { isBeyond, ...counter } = countCharge(discount);
  if (!isBeyond) {
    await writeCounter(discount, counter, executor);
  }

  return { isBeyond };
};

/** One charge at the discounted price of this subscription. */
export const countDiscountCharge = async (
  userSubscriptionId: string,
  executor: DatabaseExecutor
): Promise<{ isBeyond: boolean }> => {
  const discount = await findDiscountOfSubscription(
    userSubscriptionId,
    executor
  );

  return discount ? await count(discount, executor) : { isBeyond: false };
};

export type PoolReset = Pick<
  Transaction,
  "id" | "createdAt" | "metadata" | "subscriptionBalanceAfter"
>;

/**
 * `recurrent` filled the pool first and guessed what the card was charged;
 * `pay` knows. Puts the reset row and the counter right, once: a second pass
 * finds the row saying what `pay` says.
 */
export const correctDiscountCharge = async (
  {
    reset,
    row,
    amountMinor,
    chargedAt,
  }: {
    /** The pool reset `recurrent` made for this charge. */
    reset: PoolReset;
    row: UserSubscription;
    amountMinor: number;
    chargedAt: Date;
  },
  executor: DatabaseExecutor
): Promise<{ isBeyond: boolean }> => {
  const {
    chargedMinor,
    isBeyondDiscount,
    ...metadata
  }: NonNullable<Transaction["metadata"]> = reset.metadata ?? {};
  const recorded = chargedMinor ?? reset.subscriptionBalanceAfter;
  const unchanged = { isBeyond: false };

  // A reset older than the charge belongs to an earlier one.
  const isEarlierCharge =
    reset.createdAt.getTime() <
    chargedAt.getTime() - RECURRENT_RESET_DEDUP_WINDOW_MS;
  if (recorded === amountMinor || isEarlierCharge) {
    return unchanged;
  }

  const discount = await findDiscountOfSubscription(row.id, executor);
  if (!discount) {
    return unchanged;
  }

  const wasDiscounted = recorded === discount.discountedPriceMinor;
  const isDiscounted = amountMinor === discount.discountedPriceMinor;
  if (wasDiscounted === isDiscounted) {
    return unchanged;
  }

  let isBeyond = false;
  if (isDiscounted) {
    ({ isBeyond } = await count(discount, executor));
  } else if (!isBeyondDiscount) {
    await writeCounter(
      discount,
      uncountCharge(discount, {
        isLive: row.status !== "cancelled" && row.status !== "expired",
      }),
      executor
    );
  }

  await executor
    .update(transaction)
    .set({
      metadata: {
        ...metadata,
        ...(amountMinor === reset.subscriptionBalanceAfter
          ? {}
          : { chargedMinor: amountMinor }),
        ...(isBeyond ? { isBeyondDiscount: true } : {}),
      },
    })
    .where(eq(transaction.id, reset.id));

  return { isBeyond };
};
