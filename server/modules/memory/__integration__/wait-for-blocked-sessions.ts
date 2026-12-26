import { sql } from "drizzle-orm";

import { db } from "@/server/db/connection";

/** Resolves once `count` sessions of this database wait for a lock. */
export const waitForBlockedSessions = async (count: number): Promise<void> => {
  for (let attempt = 0; attempt < 300; attempt += 1) {
    const [row] = await db.execute<{ waiting: number }>(
      sql`SELECT count(*)::int AS "waiting" FROM pg_stat_activity
          WHERE datname = current_database() AND wait_event_type = 'Lock'`
    );
    if (row.waiting >= count) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`Fewer than ${count} sessions waited for a lock`);
};
