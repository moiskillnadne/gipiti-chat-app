import { and, eq, isNull, lt, or } from "drizzle-orm";

import { type DatabaseExecutor, db } from "@/server/db/connection";
import { apiKey } from "@/server/db/schema";
import { LAST_USED_WRITE_INTERVAL_MS } from "@/server/modules/api-keys/policy";

/**
 * One conditional UPDATE: `last_used_at` is written only when it is null or
 * older than the write interval, so a busy key costs one write per interval.
 * Returns whether a write happened.
 */
export const touchApiKeyLastUsed = async (
  { keyId, now }: { keyId: string; now: Date },
  executor: DatabaseExecutor = db
): Promise<boolean> => {
  const staleBefore = new Date(now.getTime() - LAST_USED_WRITE_INTERVAL_MS);
  const written = await executor
    .update(apiKey)
    .set({ lastUsedAt: now })
    .where(
      and(
        eq(apiKey.id, keyId),
        or(isNull(apiKey.lastUsedAt), lt(apiKey.lastUsedAt, staleBefore))
      )
    )
    .returning({ id: apiKey.id });

  return written.length > 0;
};
