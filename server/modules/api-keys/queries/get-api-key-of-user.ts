import { and, eq } from "drizzle-orm";

import { type DatabaseExecutor, db } from "@/server/db/connection";
import { type ApiKey, apiKey } from "@/server/db/schema";

/** A missing key and another user's key are both `null`. */
export const getApiKeyOfUser = async (
  { keyId, userId }: { keyId: string; userId: string },
  executor: DatabaseExecutor = db
): Promise<ApiKey | null> => {
  const [row] = await executor
    .select()
    .from(apiKey)
    .where(and(eq(apiKey.id, keyId), eq(apiKey.userId, userId)))
    .limit(1);

  return row ?? null;
};
