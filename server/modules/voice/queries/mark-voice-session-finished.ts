import { and, eq, isNull, sql } from "drizzle-orm";

import { type DatabaseExecutor, db } from "@/server/db/connection";
import { voiceSession } from "@/server/db/schema";

/**
 * Records the end of the user's own unfinished session:
 * `used_seconds = least(reserved_seconds, ceil(durationMs / 1000))`, so it can
 * only be lower than the reservation. One conditional UPDATE: a second call,
 * or one racing the first, matches no row and changes nothing. Returns whether
 * this call wrote the end.
 */
export const markVoiceSessionFinished = async (
  {
    sessionId,
    userId,
    durationMs,
  }: { sessionId: string; userId: string; durationMs: number },
  executor: DatabaseExecutor = db
): Promise<boolean> => {
  const updated = await executor
    .update(voiceSession)
    .set({
      usedSeconds: sql`least(${voiceSession.reservedSeconds}, ceil(${durationMs}::numeric / 1000)::int)`,
      finishedAt: new Date(),
    })
    .where(
      and(
        eq(voiceSession.id, sessionId),
        eq(voiceSession.userId, userId),
        isNull(voiceSession.finishedAt)
      )
    )
    .returning({ id: voiceSession.id });

  return updated.length > 0;
};
