import { eq } from "drizzle-orm";

import { db } from "@/server/db/connection";
import { type ApiKey, user } from "@/server/db/schema";
import { hashApiKey } from "@/server/modules/api-keys/hash-key";
import { generateApiKey } from "@/server/modules/api-keys/key-format";
import { MAX_ACTIVE_API_KEYS } from "@/server/modules/api-keys/policy";
import { countActiveApiKeysOfUser } from "@/server/modules/api-keys/queries/count-active-api-keys";
import { insertApiKey } from "@/server/modules/api-keys/queries/insert-api-key";
import {
  type ApiKeyInputError,
  validateApiKeyInput,
} from "@/server/modules/api-keys/validate-api-key-input";

export type CreateApiKeyResult =
  | {
      kind: "created";
      apiKey: ApiKey;
      /** The only place the full key ever exists. Never store or log it. */
      secret: string;
    }
  | { kind: "limit_reached"; limit: number }
  | { kind: "invalid_input"; error: ApiKeyInputError }
  | { kind: "user_not_found" }
  /**
   * The account's token version moved since the password was checked: a
   * password reset or "log out everywhere" happened in between.
   */
  | { kind: "credentials_changed" };

/**
 * Issues a key. The count and the insert run in one transaction that first
 * locks the user's row, so two parallel creates cannot both pass the limit.
 * The lock is `FOR NO KEY UPDATE`, as in `createAuthSession`: it makes
 * creates of one account take turns without blocking foreign-key checks.
 *
 * The same lock orders key creation against a password reset and "log out
 * everywhere" (which take it too, by updating the row): `expectedTokenVersion`
 * is the version read together with the password hash that was checked, and a
 * create whose number is no longer the account's is refused, as
 * `createAuthSession` does, so a key cannot outlive the reset.
 */
export const createApiKey = ({
  userId,
  expectedTokenVersion,
  name,
  spendLimitMinor,
  expiresAt,
  shouldAnswerErrorsAsText = false,
  now = new Date(),
}: {
  userId: string;
  /** `Account.tokenVersion` of the account whose password was checked. */
  expectedTokenVersion: number;
  name: string;
  spendLimitMinor: number | null;
  expiresAt: Date | null;
  /** Refusals come back as a normal model answer (off by default). */
  shouldAnswerErrorsAsText?: boolean;
  now?: Date;
}): Promise<CreateApiKeyResult> => {
  const validation = validateApiKeyInput(
    { name, spendLimitMinor, expiresAt },
    now
  );
  if (!validation.isValid) {
    return Promise.resolve({ kind: "invalid_input", error: validation.error });
  }

  const { secret, keyPrefix, keyLast4 } = generateApiKey();
  const keyHash = hashApiKey(secret);

  return db.transaction(async (tx): Promise<CreateApiKeyResult> => {
    const [owner] = await tx
      .select({ id: user.id, tokenVersion: user.tokenVersion })
      .from(user)
      .where(eq(user.id, userId))
      .for("no key update");

    if (!owner) {
      return { kind: "user_not_found" };
    }

    if (owner.tokenVersion !== expectedTokenVersion) {
      return { kind: "credentials_changed" };
    }

    const activeKeys = await countActiveApiKeysOfUser({ userId, now }, tx);
    if (activeKeys >= MAX_ACTIVE_API_KEYS) {
      return { kind: "limit_reached", limit: MAX_ACTIVE_API_KEYS };
    }

    const created = await insertApiKey(
      {
        userId,
        name: name.trim(),
        keyHash,
        keyPrefix,
        keyLast4,
        spendLimitMinor,
        expiresAt,
        shouldAnswerErrorsAsText,
      },
      tx
    );

    return { kind: "created", apiKey: created, secret };
  });
};
