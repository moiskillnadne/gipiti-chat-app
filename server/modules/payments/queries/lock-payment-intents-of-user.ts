import { sql } from "drizzle-orm";

import type { DatabaseExecutor } from "@/server/db/connection";

/**
 * Serialises the creation of keyed intents of one user, so that counting the
 * intents of the last hour and inserting the next one is one step: without it,
 * concurrent requests with different keys each read 19 and all insert. It is
 * an advisory lock, released when the transaction ends, so it also covers a
 * user with no intent yet (there is no row to lock). Call it first inside a
 * transaction, and query only through that transaction while it is held.
 */
export const lockPaymentIntentsOfUser = async (
  { userId }: { userId: string },
  executor: DatabaseExecutor
): Promise<void> => {
  await executor.execute(
    sql`SELECT pg_advisory_xact_lock(hashtextextended(${`payment-intent:${userId}`}, 0))`
  );
};
