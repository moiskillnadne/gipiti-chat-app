/**
 * The writes of a discount row outside a charge. Each is conditional on what
 * its caller read and runs under the user's lock.
 */
import { and, eq } from "drizzle-orm";
import {
  type SubscriptionDiscount,
  type SubscriptionDiscountStatus,
  subscriptionDiscount,
} from "@/server/db/schema";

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
 * Forget a `pending` discount, so the account keeps its one discount. Only
 * while nobody has touched the row since it was read.
 */
export const deletePendingDiscount = async ({
  userId,
  id,
  updatedAt,
}: Pick<
  SubscriptionDiscount,
  "userId" | "id" | "updatedAt"
>): Promise<boolean> =>
  await underUserLock(userId, async (tx) => {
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
