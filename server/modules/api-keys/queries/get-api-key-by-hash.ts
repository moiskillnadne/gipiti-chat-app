import { eq } from "drizzle-orm";

import { type DatabaseExecutor, db } from "@/server/db/connection";
import { type ApiKey, apiKey } from "@/server/db/schema";

/** The row whatever its status: the caller decides what a revoked key means. */
export const getApiKeyByHash = async (
  keyHash: string,
  executor: DatabaseExecutor = db
): Promise<ApiKey | null> => {
  const [row] = await executor
    .select()
    .from(apiKey)
    .where(eq(apiKey.keyHash, keyHash))
    .limit(1);

  return row ?? null;
};
