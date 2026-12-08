import type { ApiKey } from "@/server/db/schema";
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
  /** Missing, another user's, or revoked. */
  | { kind: "not_found" }
  | { kind: "invalid_input"; error: ApiKeyInputError };

/** `null` clears the limit or the expiry; `undefined` leaves it alone. */
export const updateApiKey = async ({
  userId,
  keyId,
  name,
  spendLimitMinor,
  expiresAt,
  now = new Date(),
}: {
  userId: string;
  keyId: string;
} & ApiKeyChanges & { now?: Date }): Promise<UpdateApiKeyResult> => {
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
    changes: {
      name: name?.trim(),
      spendLimitMinor,
      expiresAt,
    },
  });

  return updated ? { kind: "updated", apiKey: updated } : { kind: "not_found" };
};
