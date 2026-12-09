import { type DatabaseExecutor, db } from "@/server/db/connection";
import { type ApiKey, apiKey } from "@/server/db/schema";

export type NewApiKeyValues = {
  userId: string;
  name: string;
  keyHash: string;
  keyPrefix: string;
  keyLast4: string;
  spendLimitMinor: number | null;
  expiresAt: Date | null;
  shouldAnswerErrorsAsText?: boolean;
};

export const insertApiKey = async (
  values: NewApiKeyValues,
  executor: DatabaseExecutor = db
): Promise<ApiKey> => {
  const [created] = await executor.insert(apiKey).values(values).returning();

  return created;
};
