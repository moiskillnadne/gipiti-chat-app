import { and, eq, sql } from "drizzle-orm";

import { type DatabaseExecutor, db } from "@/server/db/connection";
import { voiceSession } from "@/server/db/schema";

/**
 * Counts a transcribed recording against the user's own session:
 * `used_seconds = least(reserved, greatest(used, ceil(durationMs / 1000)))`,
 * also for a finished session, so a `finish` sent first cannot make the
 * transcription free. It never lowers the usage, and it closes the session, so
 * a later `finish` cannot either. One UPDATE.
 */
export const countVoiceSessionSeconds = async (
  {
    sessionId,
    userId,
    durationMs,
  }: { sessionId: string; userId: string; durationMs: number },
  executor: DatabaseExecutor = db
): Promise<void> => {
  await executor
    .update(voiceSession)
    .set({
      usedSeconds: sql`least(${voiceSession.reservedSeconds}, greatest(coalesce(${voiceSession.usedSeconds}, 0), ceil(${durationMs}::numeric / 1000)::int))`,
      finishedAt: sql`coalesce(${voiceSession.finishedAt}, now())`,
    })
    .where(
      and(eq(voiceSession.id, sessionId), eq(voiceSession.userId, userId))
    );
};
