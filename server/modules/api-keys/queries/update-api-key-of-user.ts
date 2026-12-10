import { and, eq, gt, isNull, or } from "drizzle-orm";

import { type DatabaseExecutor, db } from "@/server/db/connection";
import { type ApiKey, apiKey } from "@/server/db/schema";

export type ApiKeyChanges = {
  name?: string;
  spendLimitMinor?: number | null;
  expiresAt?: Date | null;
  shouldAnswerErrorsAsText?: boolean;
};

/**
 * Applies the given fields (`null` clears a limit or an expiry; `undefined`
 * leaves it). A revoked key, an expired key (it is as final as a revoked
 * one: editing it would reactivate it past the active-keys limit), a missing
 * key and another user's key are all `null`.
 */
export const updateApiKeyOfUser = async (
  {
    keyId,
    userId,
    changes,
    now,
  }: { keyId: string; userId: string; changes: ApiKeyChanges; now: Date },
  executor: DatabaseExecutor = db
): Promise<ApiKey | null> => {
  const ownActiveKey = and(
    eq(apiKey.id, keyId),
    eq(apiKey.userId, userId),
    isNull(apiKey.revokedAt),
    or(isNull(apiKey.expiresAt), gt(apiKey.expiresAt, now))
  );
  // Built field by field: only these four columns may ever be written here.
  const definedChanges: Partial<
    Pick<
      ApiKey,
      "name" | "spendLimitMinor" | "expiresAt" | "shouldAnswerErrorsAsText"
    >
  > = {};
  if (changes.name !== undefined) {
    definedChanges.name = changes.name;
  }
  if (changes.spendLimitMinor !== undefined) {
    definedChanges.spendLimitMinor = changes.spendLimitMinor;
  }
  if (changes.expiresAt !== undefined) {
    definedChanges.expiresAt = changes.expiresAt;
  }
  if (changes.shouldAnswerErrorsAsText !== undefined) {
    definedChanges.shouldAnswerErrorsAsText = changes.shouldAnswerErrorsAsText;
  }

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
