import { sql } from "drizzle-orm";

import type { DatabaseExecutor } from "@/server/db/connection";

/**
 * Makes payouts of one inviter take turns until the transaction ends, so that
 * two of them cannot both pass the monthly limit.
 */
export const lockReferrer = async (
  referrerUserId: string,
  executor: DatabaseExecutor
): Promise<void> => {
  await executor.execute(
    sql`SELECT pg_advisory_xact_lock(hashtextextended(${`referral-referrer:${referrerUserId}`}, 0))`
  );
};
