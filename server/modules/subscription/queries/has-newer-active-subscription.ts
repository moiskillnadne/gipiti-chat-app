import { and, eq, gt, gte, ne } from "drizzle-orm";

import { type DatabaseExecutor, db } from "@/server/db/connection";
import { userSubscription } from "@/server/db/schema";

/**
 * Whether the user has an `active` subscription bought after `boughtAt` (a
 * row's `createdAt` is the time of the charge that bought it). A charge or a
 * notification about an older plan must then not touch the newer one.
 *
 * Charge times have whole seconds, so two can be equal. For an existing row
 * (`exceptRowId`) the `active` one wins the tie: only one row is `active`, so
 * two rows can never retire each other. A purchase with no row yet replaces a
 * plan bought in the same second (it is the one being applied).
 */
export const hasNewerActiveSubscription = async (
  {
    userId,
    boughtAt,
    exceptRowId,
  }: { userId: string; boughtAt: Date; exceptRowId?: string },
  executor: DatabaseExecutor = db
): Promise<boolean> => {
  const newer = await executor
    .select({ id: userSubscription.id })
    .from(userSubscription)
    .where(
      and(
        eq(userSubscription.userId, userId),
        eq(userSubscription.status, "active"),
        exceptRowId
          ? gte(userSubscription.createdAt, boughtAt)
          : gt(userSubscription.createdAt, boughtAt),
        exceptRowId ? ne(userSubscription.id, exceptRowId) : undefined
      )
    )
    .limit(1);

  return newer.length > 0;
};
