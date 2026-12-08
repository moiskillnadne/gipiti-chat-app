import { and, count, eq, gte, lt, sql } from "drizzle-orm";

import { type DatabaseExecutor, db } from "@/server/db/connection";
import { voiceSession } from "@/server/db/schema";

export type VoiceUsageOfDay = {
  /** Sessions started in the day, finished or not. */
  sessionCount: number;
  /** Used seconds of finished sessions plus reserved seconds of the others. */
  secondsCounted: number;
};

/**
 * What the user's sessions created in `[dayStart, dayEnd)` weigh against the
 * daily allowance: a finished session counts what it used, an unfinished one
 * its whole reservation. The bounds are computed by the caller (UTC days), not
 * by the database session's time zone.
 */
export const getVoiceUsageOfDay = async (
  {
    userId,
    dayStart,
    dayEnd,
  }: { userId: string; dayStart: Date; dayEnd: Date },
  executor: DatabaseExecutor = db
): Promise<VoiceUsageOfDay> => {
  const [row] = await executor
    .select({
      sessionCount: count(),
      secondsCounted: sql<number>`coalesce(sum(coalesce(${voiceSession.usedSeconds}, ${voiceSession.reservedSeconds})), 0)::int`,
    })
    .from(voiceSession)
    .where(
      and(
        eq(voiceSession.userId, userId),
        gte(voiceSession.createdAt, dayStart),
        lt(voiceSession.createdAt, dayEnd)
      )
    );

  return {
    sessionCount: row?.sessionCount ?? 0,
    secondsCounted: row?.secondsCounted ?? 0,
  };
};
