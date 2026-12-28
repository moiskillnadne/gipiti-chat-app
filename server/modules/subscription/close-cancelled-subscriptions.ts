import { and, eq, lte } from "drizzle-orm";
import { db } from "@/server/db/connection";
import { type UserSubscription, userSubscription } from "@/server/db/schema";
import { lockSubscriptionOfUser } from "@/server/modules/subscription/queries/lock-subscription-of-user";
import { assignFreePlan } from "@/server/modules/subscription/subscription-init";

const LOG_PREFIX = "[Cron:CleanupCancelled]";

export type CloseCancelledResult = {
  cleaned: number;
  /** Rows left as they were; the next run picks them up again. */
  failedCount: number;
};

const endedCondition = (now: Date) =>
  and(
    eq(userSubscription.cancelAtPeriodEnd, true),
    lte(userSubscription.currentPeriodEnd, now),
    eq(userSubscription.status, "active")
  );

/**
 * Close one row and move its user to the free state in one transaction, so a
 * failed downgrade leaves the row to be picked up again. False when the row
 * changed since the list was read.
 */
const closeRow = async (row: UserSubscription, now: Date): Promise<boolean> =>
  await db.transaction(async (tx) => {
    await lockSubscriptionOfUser({ userId: row.userId }, tx);

    const closed = await tx
      .update(userSubscription)
      .set({ status: "cancelled", cancelledAt: now, updatedAt: now })
      .where(and(eq(userSubscription.id, row.id), endedCondition(now)))
      .returning({ id: userSubscription.id });

    if (closed.length === 0) {
      return false;
    }

    // No-ops when the user has another active subscription.
    await assignFreePlan(row.userId, tx);
    return true;
  });

/** Close the cancelled subscriptions whose paid period is over. */
export const closeCancelledSubscriptions = async (
  now: Date = new Date()
): Promise<CloseCancelledResult> => {
  const rows = await db
    .select()
    .from(userSubscription)
    .where(endedCondition(now));

  console.log(
    `${LOG_PREFIX} Found ${rows.length} cancelled subscriptions past period end`
  );

  let cleaned = 0;
  let failedCount = 0;

  for (const row of rows) {
    // One failing row must not stop the others.
    try {
      cleaned += (await closeRow(row, now)) ? 1 : 0;
    } catch (error) {
      failedCount++;
      console.error(
        `${LOG_PREFIX} Failed to close subscription ${row.id} of user ${row.userId}:`,
        error
      );
    }
  }

  return { cleaned, failedCount };
};
