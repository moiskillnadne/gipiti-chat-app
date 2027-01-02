import { sql } from "drizzle-orm";

import { db } from "@/server/db/connection";

/**
 * Runs the work alone, or returns null when another run is at it. The lock
 * belongs to a transaction, which keeps one server connection also behind the
 * pooler, where a session lock would be lost. The transaction does nothing
 * else: the work queries through the pool.
 */
export const withRunLock = async <Result>(
  work: () => Promise<Result>
): Promise<Result | null> =>
  await db.transaction(async (tx): Promise<Result | null> => {
    const [row] = await tx.execute(
      sql`SELECT pg_try_advisory_xact_lock(hashtextextended('lifecycle-emails', 0)) AS "isLocked"`
    );

    return row?.isLocked ? await work() : null;
  });
