import { and, eq } from "drizzle-orm";

import { type DatabaseExecutor, db } from "@/server/db/connection";
import { type VoiceSession, voiceSession } from "@/server/db/schema";

/** The user's own session, or null for a missing one and for another user's. */
export const getVoiceSessionOfUser = async (
  { sessionId, userId }: { sessionId: string; userId: string },
  executor: DatabaseExecutor = db
): Promise<VoiceSession | null> => {
  const [row] = await executor
    .select()
    .from(voiceSession)
    .where(and(eq(voiceSession.id, sessionId), eq(voiceSession.userId, userId)))
    .limit(1);

  return row ?? null;
};
