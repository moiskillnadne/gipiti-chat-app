import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";

import type { DatabaseExecutor } from "@/server/db/connection";
import { userSubscription } from "@/server/db/schema";

const LIVE_STATUSES = ["active", "past_due"] as const;

/**
 * Whether a row can still be charged: it names a recurrent and nobody has
 * cancelled it. Call it under `lockSubscriptionOfUser`.
 */
export const hasLiveRecurrent = async (
  userId: string,
  executor: DatabaseExecutor
): Promise<boolean> => {
  const rows = await executor
    .select({ id: userSubscription.id })
    .from(userSubscription)
    .where(
      and(
        eq(userSubscription.userId, userId),
        inArray(userSubscription.status, [...LIVE_STATUSES]),
        eq(userSubscription.cancelAtPeriodEnd, false),
        isNotNull(userSubscription.externalSubscriptionId)
      )
    )
    .limit(1);

  return rows.length > 0;
};

/**
 * Closes every row of a deleted account and forgets its cards. The rows
 * stay: payments hang on them, and the CloudPayments webhooks ignore or decline
 * a charge of a closed one.
 */
export const closeSubscriptionsOfDeletedAccount = async (
  { userId, now }: { userId: string; now: Date },
  executor: DatabaseExecutor
): Promise<void> => {
  await executor
    .update(userSubscription)
    .set({
      status: "cancelled",
      cancelAtPeriodEnd: true,
      cancelledAt: sql`coalesce(${userSubscription.cancelledAt}, ${sql.param(now, userSubscription.cancelledAt)})`,
      updatedAt: now,
    })
    .where(
      and(
        eq(userSubscription.userId, userId),
        inArray(userSubscription.status, [...LIVE_STATUSES])
      )
    );
  await executor
    .update(userSubscription)
    .set({ cardToken: null, cardMask: null })
    .where(eq(userSubscription.userId, userId));
};
