import { type DatabaseExecutor, db } from "@/server/db/connection";
import { type VoiceSession, voiceSession } from "@/server/db/schema";

export type NewVoiceSession = {
  userId: string;
  model: string;
  reservedSeconds: number;
  /** For tests that place a session in a given day; defaults to now. */
  createdAt?: Date;
};

export const insertVoiceSession = async (
  values: NewVoiceSession,
  executor: DatabaseExecutor = db
): Promise<VoiceSession> => {
  const [created] = await executor
    .insert(voiceSession)
    .values({ ...values, createdAt: values.createdAt ?? new Date() })
    .returning();

  return created;
};
