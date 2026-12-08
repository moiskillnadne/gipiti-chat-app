import { and, eq } from "drizzle-orm";

import { type DatabaseExecutor, db } from "@/server/db/connection";
import { voiceSession } from "@/server/db/schema";

/** Removes a session that never got its token, so it counts for nothing. */
export const deleteVoiceSessionOfUser = async (
  { sessionId, userId }: { sessionId: string; userId: string },
  executor: DatabaseExecutor = db
): Promise<void> => {
  await executor
    .delete(voiceSession)
    .where(
      and(eq(voiceSession.id, sessionId), eq(voiceSession.userId, userId))
    );
};
