import { desc, eq } from "drizzle-orm";

import { type DatabaseExecutor, db } from "@/server/db/connection";
import { type ApiKey, apiKey } from "@/server/db/schema";

/** All keys of the user, revoked and expired included, newest first. */
export const listApiKeysOfUser = async (
  userId: string,
  executor: DatabaseExecutor = db
): Promise<ApiKey[]> =>
  executor
    .select()
    .from(apiKey)
    .where(eq(apiKey.userId, userId))
    .orderBy(desc(apiKey.createdAt), desc(apiKey.id));
