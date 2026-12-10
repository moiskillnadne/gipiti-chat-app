import type { ApiKey } from "@/server/db/schema";
import { isUuid } from "@/server/modules/api-keys/is-uuid";
import {
  type ApiKeyChanges,
  updateApiKeyOfUser,
} from "@/server/modules/api-keys/queries/update-api-key-of-user";
import {
  type ApiKeyInputError,
  validateApiKeyInput,
} from "@/server/modules/api-keys/validate-api-key-input";

export type UpdateApiKeyResult =
  | { kind: "updated"; apiKey: ApiKey }
  /**
   * Missing, another user's, malformed id, revoked or expired: revoked and
   * expired keys cannot be edited.
   */
  | { kind: "not_found" }
  | { kind: "invalid_input"; error: ApiKeyInputError };

/** `null` clears the limit or the expiry; `undefined` leaves it alone. */
export const updateApiKey = async ({
  userId,
  keyId,
  name,
  spendLimitMinor,
  expiresAt,
  shouldAnswerErrorsAsText,
  now = new Date(),
}: {
  userId: string;
  keyId: string;
} & ApiKeyChanges & { now?: Date }): Promise<UpdateApiKeyResult> => {
  if (!isUuid(keyId)) {
    return { kind: "not_found" };
  }

  const validation = validateApiKeyInput(
    { name, spendLimitMinor, expiresAt },
    now
  );
  if (!validation.isValid) {
    return { kind: "invalid_input", error: validation.error };
  }

  const updated = await updateApiKeyOfUser({
    keyId,
    userId,
    now,
    changes: {
      name: name?.trim(),
      spendLimitMinor,
      expiresAt,
      shouldAnswerErrorsAsText,
    },
  });

  return updated ? { kind: "updated", apiKey: updated } : { kind: "not_found" };
};
