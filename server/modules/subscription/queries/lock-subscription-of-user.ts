import { sql } from "drizzle-orm";

import type { DatabaseExecutor } from "@/server/db/connection";

/**
 * Serialises everything that changes a user's subscription rows together with
 * the subscription pool: the `pay` and `recurrent` notifications, the
 * period-end crons and the user's cancel. It is an advisory lock, released when
 * the transaction ends, so it also covers a user with no row yet. Call it first
 * inside a transaction, read the rows again after it, and query only through
 * that transaction while it is held.
 */
export const lockSubscriptionOfUser = async (
  { userId }: { userId: string },
  executor: DatabaseExecutor
): Promise<void> => {
  await executor.execute(
    sql`SELECT pg_advisory_xact_lock(hashtextextended(${`subscription:${userId}`}, 0))`
  );
};
