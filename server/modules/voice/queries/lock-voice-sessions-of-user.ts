import { sql } from "drizzle-orm";

import type { DatabaseExecutor } from "@/server/db/connection";

/**
 * Serialises the starts of one user, so that reading the day's total and
 * inserting the next reservation is one step: without it, concurrent starts
 * each read the same total and all reserve. An advisory lock, released when
 * the transaction ends, so it also covers a user with no session yet. Call it
 * first inside a transaction and query only through that transaction.
 */
export const lockVoiceSessionsOfUser = async (
  { userId }: { userId: string },
  executor: DatabaseExecutor
): Promise<void> => {
  await executor.execute(
    sql`SELECT pg_advisory_xact_lock(hashtextextended(${`voice-session:${userId}`}, 0))`
  );
};
