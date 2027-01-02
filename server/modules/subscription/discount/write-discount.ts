/**
 * The writes of a discount row outside a charge. Each is conditional on what
 * its caller read and runs under the user's lock.
 */
import { and, eq } from "drizzle-orm";
import type { DatabaseExecutor } from "@/server/db/connection";
import {
  type SubscriptionDiscount,
  type SubscriptionDiscountStatus,
  subscriptionDiscount,
  userSubscription,
} from "@/server/db/schema";

import { isWanted } from "./recurrent-charges";
import { underUserLock } from "./under-user-lock";

/** `pending` becomes `active`; false when it was no longer `pending`. */
export const activatePendingDiscount = async (
  userId: string,
  discountId: string
): Promise<boolean> =>
  await setDiscountStatus(
    { userId, id: discountId, status: "pending" },
    "active"
  );

/** False when the row no longer has the status that was read. */
export const setDiscountStatus = async (
  {
    userId,
    id,
    status,
  }: Pick<SubscriptionDiscount, "userId" | "id" | "status">,
  nextStatus: SubscriptionDiscountStatus
): Promise<boolean> =>
  await underUserLock(userId, async (tx) => {
    const written = await tx
      .update(subscriptionDiscount)
      .set({ status: nextStatus, updatedAt: new Date() })
      .where(
        and(
          eq(subscriptionDiscount.id, id),
          eq(subscriptionDiscount.status, status)
        )
      )
      .returning({ id: subscriptionDiscount.id });

    return written.length > 0;
  });

/**
 * Mark a new attempt on the row, strictly later than the one before even within
 * one millisecond, so that a delete of what was read earlier finds nothing.
 * Call it in a transaction that holds the user's lock.
 */
export const bumpAttempt = async (
  { id, updatedAt }: Pick<SubscriptionDiscount, "id" | "updatedAt">,
  now: Date,
  executor: DatabaseExecutor
): Promise<SubscriptionDiscount> => {
  const [bumped] = await executor
    .update(subscriptionDiscount)
    .set({
      updatedAt: new Date(Math.max(now.getTime(), updatedAt.getTime() + 1)),
    })
    .where(eq(subscriptionDiscount.id, id))
    .returning();

  return bumped;
};

/**
 * Forget a `pending` discount, so the account keeps its one discount. Only
 * while nobody has touched the row since it was read and, when a recurrent is
 * named, while its subscription still wants that recurrent.
 */
export const deletePendingDiscount = async (
  {
    userId,
    id,
    updatedAt,
    userSubscriptionId,
  }: Pick<
    SubscriptionDiscount,
    "userId" | "id" | "updatedAt" | "userSubscriptionId"
  >,
  stillOnRecurrent?: string
): Promise<boolean> =>
  await underUserLock(userId, async (tx) => {
    if (stillOnRecurrent) {
      const [row] = await tx
        .select()
        .from(userSubscription)
        .where(eq(userSubscription.id, userSubscriptionId))
        .limit(1);
      if (!isWanted(row, stillOnRecurrent)) {
        return false;
      }
    }

    const deleted = await tx
      .delete(subscriptionDiscount)
      .where(
        and(
          eq(subscriptionDiscount.id, id),
          eq(subscriptionDiscount.status, "pending"),
          eq(subscriptionDiscount.updatedAt, updatedAt)
        )
      )
      .returning({ id: subscriptionDiscount.id });

    return deleted.length > 0;
  });
