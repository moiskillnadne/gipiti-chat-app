import { and, eq, isNull } from "drizzle-orm";

import { type DatabaseExecutor, db } from "@/server/db/connection";
import { apiKey } from "@/server/db/schema";
import type { ApiKeyRevocationReason } from "@/server/modules/api-keys/policy";

/**
 * Marks one key of the user revoked, only if it is not revoked yet (the
 * first reason and time stay). Returns whether this call revoked it.
 */
export const revokeApiKeyOfUser = async (
  {
    keyId,
    userId,
    reason,
    now,
  }: {
    keyId: string;
    userId: string;
    reason: ApiKeyRevocationReason;
    now: Date;
  },
  executor: DatabaseExecutor = db
): Promise<boolean> => {
  const revoked = await executor
    .update(apiKey)
    .set({ revokedAt: now, revokedReason: reason })
    .where(
      and(
        eq(apiKey.id, keyId),
        eq(apiKey.userId, userId),
        isNull(apiKey.revokedAt)
      )
    )
    .returning({ id: apiKey.id });

  return revoked.length > 0;
};

/**
 * Revokes every key of the user that is not revoked yet. Pass `executor` to
 * run inside the caller's transaction (password reset, log out everywhere).
 * Returns how many keys this call revoked.
 */
export const revokeAllApiKeysOfUser = async (
  {
    userId,
    reason,
    now,
  }: { userId: string; reason: ApiKeyRevocationReason; now: Date },
  executor: DatabaseExecutor = db
): Promise<number> => {
  const revoked = await executor
    .update(apiKey)
    .set({ revokedAt: now, revokedReason: reason })
    .where(and(eq(apiKey.userId, userId), isNull(apiKey.revokedAt)))
    .returning({ id: apiKey.id });

  return revoked.length;
};
