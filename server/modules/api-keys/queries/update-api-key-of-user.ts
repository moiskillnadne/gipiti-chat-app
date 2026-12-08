import { and, eq, isNull } from "drizzle-orm";

import { type DatabaseExecutor, db } from "@/server/db/connection";
import { type ApiKey, apiKey } from "@/server/db/schema";

export type ApiKeyChanges = {
  name?: string;
  spendLimitMinor?: number | null;
  expiresAt?: Date | null;
};

/**
 * Applies the given fields (`null` clears a limit or an expiry; `undefined`
 * leaves it). A revoked key, a missing key and another user's key are all
 * `null`.
 */
export const updateApiKeyOfUser = async (
  {
    keyId,
    userId,
    changes,
  }: { keyId: string; userId: string; changes: ApiKeyChanges },
  executor: DatabaseExecutor = db
): Promise<ApiKey | null> => {
  const ownActiveKey = and(
    eq(apiKey.id, keyId),
    eq(apiKey.userId, userId),
    isNull(apiKey.revokedAt)
  );
  const definedChanges = Object.fromEntries(
    Object.entries(changes).filter(([, value]) => value !== undefined)
  );

  // An empty SET is invalid SQL: with nothing to change, only read.
  if (Object.keys(definedChanges).length === 0) {
    const [current] = await executor
      .select()
      .from(apiKey)
      .where(ownActiveKey)
      .limit(1);

    return current ?? null;
  }

  const [updated] = await executor
    .update(apiKey)
    .set(definedChanges)
    .where(ownActiveKey)
    .returning();

  return updated ?? null;
};
