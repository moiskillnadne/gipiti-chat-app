import type { DatabaseExecutor } from "@/server/db/connection";
import { isUuid } from "@/server/modules/api-keys/is-uuid";
import type { ApiKeyRevocationReason } from "@/server/modules/api-keys/policy";
import { getApiKeyOfUser } from "@/server/modules/api-keys/queries/get-api-key-of-user";
import {
  revokeAllApiKeysOfUser,
  revokeApiKeyOfUser,
} from "@/server/modules/api-keys/queries/revoke-api-keys";

export type RevokeApiKeyResult =
  /** Also the answer for a key that was already revoked. */
  | { kind: "revoked" }
  /** Missing, another user's, or a malformed id. */
  | { kind: "not_found" };

export const revokeApiKey = async ({
  userId,
  keyId,
  reason,
  now = new Date(),
}: {
  userId: string;
  keyId: string;
  reason: ApiKeyRevocationReason;
  now?: Date;
}): Promise<RevokeApiKeyResult> => {
  if (!isUuid(keyId)) {
    return { kind: "not_found" };
  }

  const hasRevokedNow = await revokeApiKeyOfUser({
    keyId,
    userId,
    reason,
    now,
  });
  if (hasRevokedNow) {
    return { kind: "revoked" };
  }

  // Nothing changed: either the key was revoked before (idempotent success)
  // or it is not the caller's.
  const existing = await getApiKeyOfUser({ keyId, userId });

  return existing ? { kind: "revoked" } : { kind: "not_found" };
};

/**
 * Revokes every live key of the user and returns how many. Pass `tx` to run
 * inside a caller's transaction. The password reset and "log out everywhere"
 * do not use this: they call the query `revokeAllApiKeysOfUser` with their
 * own transaction handle.
 */
export const revokeAllApiKeys = ({
  userId,
  reason,
  tx,
  now = new Date(),
}: {
  userId: string;
  reason: ApiKeyRevocationReason;
  tx?: DatabaseExecutor;
  now?: Date;
}): Promise<number> => revokeAllApiKeysOfUser({ userId, reason, now }, tx);
