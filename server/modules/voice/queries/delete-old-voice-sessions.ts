import { lt } from "drizzle-orm";

import { type DatabaseExecutor, db } from "@/server/db/connection";
import { voiceSession } from "@/server/db/schema";

/**
 * Deletes sessions created before `before`; returns how many were removed.
 * The `created_at`-only filter scans the table sequentially, which is fine at
 * this size (at most 40 rows per user per day, kept 30 days).
 */
export const deleteVoiceSessionsCreatedBefore = async (
  before: Date,
  executor: DatabaseExecutor = db
): Promise<number> => {
  const deleted = await executor
    .delete(voiceSession)
    .where(lt(voiceSession.createdAt, before))
    .returning({ id: voiceSession.id });

  return deleted.length;
};
