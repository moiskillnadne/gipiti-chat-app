import { and, eq, gt, isNotNull, lte, ne } from "drizzle-orm";

import type { DatabaseExecutor } from "@/server/db/connection";
import { userSubscription } from "@/server/db/schema";

/**
 * The plan that replaced the user's other rows is being taken back (a full
 * refund), so nothing newer marks their recurrents for the cron any more. Flag
 * them for cancel and end their period: `closeSupersededSubscriptions` then
 * stops each recurrent, retrying until the provider confirms, and `check`
 * declines their charges meanwhile. Only rows bought no later than the
 * refunded one (`boughtUntil`): a newer plan was not replaced by it.
 */
export const retireReplacedSubscriptions = async (
  {
    userId,
    exceptRowId,
    boughtUntil,
    now,
  }: { userId: string; exceptRowId: string; boughtUntil: Date; now: Date },
  executor: DatabaseExecutor
): Promise<void> => {
  const isReplacedRow = and(
    eq(userSubscription.userId, userId),
    ne(userSubscription.id, exceptRowId),
    eq(userSubscription.status, "past_due"),
    isNotNull(userSubscription.externalSubscriptionId),
    lte(userSubscription.createdAt, boughtUntil)
  );
  // Before `now`: the refunded row ends at `now` and must stay the latest.
  const endedAt = new Date(now.getTime() - 1000);

  await executor
    .update(userSubscription)
    .set({ currentPeriodEnd: endedAt, updatedAt: now })
    .where(and(isReplacedRow, gt(userSubscription.currentPeriodEnd, endedAt)));

  await executor
    .update(userSubscription)
    .set({ cancelAtPeriodEnd: true, cancelledAt: now, updatedAt: now })
    .where(isReplacedRow);
};
