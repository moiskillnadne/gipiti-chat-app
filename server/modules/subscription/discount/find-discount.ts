import { and, eq } from "drizzle-orm";
import { type DatabaseExecutor, db } from "@/server/db/connection";
import {
  type Subscription,
  type SubscriptionDiscount,
  subscription,
  subscriptionDiscount,
  type UserSubscription,
  userSubscription,
} from "@/server/db/schema";
import { priceForCurrency } from "@/server/modules/billing/subscriptions";

export const findDiscountOfUser = async (
  userId: string,
  executor: DatabaseExecutor = db
): Promise<SubscriptionDiscount | null> => {
  const [row] = await executor
    .select()
    .from(subscriptionDiscount)
    .where(eq(subscriptionDiscount.userId, userId))
    .limit(1);

  return row ?? null;
};

export const findDiscountOfSubscription = async (
  userSubscriptionId: string,
  executor: DatabaseExecutor = db
): Promise<SubscriptionDiscount | null> => {
  const [row] = await executor
    .select()
    .from(subscriptionDiscount)
    .where(eq(subscriptionDiscount.userSubscriptionId, userSubscriptionId))
    .limit(1);

  return row ?? null;
};

export type DiscountedCharge = {
  row: UserSubscription;
  /** The plan of the discounted subscription. */
  plan: Subscription;
  /** The catalog price: what the charge puts on the balance. */
  fullPriceMinor: number;
};

/**
 * What a charge of `amountMinor` by this recurrent is, when it is the
 * discounted price of the subscription the recurrent belongs to. Whatever the
 * discount's status: the provider may charge it before we heard the update went
 * through, or before the price returned. Null for any other charge.
 */
export const findDiscountedCharge = async (
  {
    userId,
    externalSubscriptionId,
    amountMinor,
  }: {
    userId: string;
    externalSubscriptionId: string | undefined;
    amountMinor: number;
  },
  executor: DatabaseExecutor = db
): Promise<DiscountedCharge | null> => {
  if (!externalSubscriptionId) {
    return null;
  }

  const [found] = await executor
    .select({ row: userSubscription, plan: subscription })
    .from(subscriptionDiscount)
    .innerJoin(
      userSubscription,
      eq(subscriptionDiscount.userSubscriptionId, userSubscription.id)
    )
    .innerJoin(
      subscription,
      eq(userSubscription.subscriptionId, subscription.id)
    )
    .where(
      and(
        eq(subscriptionDiscount.userId, userId),
        eq(userSubscription.externalSubscriptionId, externalSubscriptionId),
        eq(subscriptionDiscount.discountedPriceMinor, amountMinor)
      )
    )
    .limit(1);

  if (!found) {
    return null;
  }

  const fullPriceMinor = await priceForCurrency(
    found.plan.id,
    found.row.currencyCode,
    executor
  );

  return fullPriceMinor === null ? null : { ...found, fullPriceMinor };
};
