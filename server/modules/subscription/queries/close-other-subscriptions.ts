import { and, eq, inArray, isNotNull, isNull, ne, or } from "drizzle-orm";

import type { DatabaseExecutor } from "@/server/db/connection";
import { userSubscription } from "@/server/db/schema";

/**
 * Make room for the one row the user keeps (`keepRowId`, or a row about to be
 * inserted), before it becomes `active`.
 *
 * Another row with a recurrent of its own stays `past_due`: the provider may
 * still charge that card, and `closeSupersededSubscriptions` (cron) stops the
 * recurrent and only then closes the row, however many runs it takes. Every
 * other row is closed now.
 */
export const closeOtherSubscriptions = async (
  {
    userId,
    keepRowId,
    keepExternalId,
    now,
  }: {
    userId: string;
    keepRowId?: string;
    keepExternalId: string | null;
    now: Date;
  },
  executor: DatabaseExecutor
): Promise<void> => {
  const isOtherRow = and(
    eq(userSubscription.userId, userId),
    keepRowId ? ne(userSubscription.id, keepRowId) : undefined
  );
  const isSameRecurrent = keepExternalId
    ? eq(userSubscription.externalSubscriptionId, keepExternalId)
    : undefined;

  await executor
    .update(userSubscription)
    .set({ status: "past_due", updatedAt: now })
    .where(
      and(
        isOtherRow,
        eq(userSubscription.status, "active"),
        isNotNull(userSubscription.externalSubscriptionId),
        keepExternalId
          ? ne(userSubscription.externalSubscriptionId, keepExternalId)
          : undefined
      )
    );

  await executor
    .update(userSubscription)
    .set({ status: "cancelled", cancelledAt: now, updatedAt: now })
    .where(
      and(
        isOtherRow,
        inArray(userSubscription.status, ["active", "past_due"]),
        or(isNull(userSubscription.externalSubscriptionId), isSameRecurrent)
      )
    );
};
