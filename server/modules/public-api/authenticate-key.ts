import { deriveApiKeyStatus } from "@/server/modules/api-keys/api-key-status";
import { hashApiKey } from "@/server/modules/api-keys/hash-key";
import { isWellFormedApiKey } from "@/server/modules/api-keys/key-format";
import { getApiKeyByHash } from "@/server/modules/api-keys/queries/get-api-key-by-hash";
import { getUserById } from "@/server/modules/users/queries/get-by-id";

/** The fields of a key the public API needs; never the hash. */
export type AuthenticatedApiKey = {
  id: string;
  userId: string;
  name: string;
  /** Monthly limit in minor units of the account's currency; null is none. */
  spendLimitMinor: number | null;
};

export type ApiKeyRefusal =
  | "missing"
  | "malformed"
  | "unknown"
  | "revoked"
  | "expired"
  | "email_not_verified"
  | "disabled";

export type ApiKeyAuthentication =
  | { kind: "authenticated"; apiKey: AuthenticatedApiKey; userId: string }
  | { kind: ApiKeyRefusal };

/**
 * Refusals that say the caller does not hold a working key. They count
 * against the per-IP limiter for bad keys; the others are about an account
 * whose key is genuine.
 */
export const isBadKeyRefusal = (kind: ApiKeyAuthentication["kind"]): boolean =>
  kind === "missing" ||
  kind === "malformed" ||
  kind === "unknown" ||
  kind === "revoked" ||
  kind === "expired";

const BEARER_HEADER = /^Bearer\s+(\S+)$/i;

/** The token of `Authorization: Bearer <token>`, or null for any other shape. */
const readBearerToken = (authorizationHeader: string | null): string | null => {
  const match = authorizationHeader?.trim().match(BEARER_HEADER);

  return match?.[1] ?? null;
};

/**
 * Decides whether a request may use the public API. The checks run from the
 * cheapest: the header, the key's shape and checksum (no database), the row
 * by hash, revoked, expired, the owner's verified email (read from the
 * database, no session is trusted), then the feature flag for the owner,
 * which the caller passes in (this module may not import the flag).
 *
 * The balance is not checked here: that is the budget step of the paid
 * endpoints. Never throws for bad input; a database failure does throw.
 */
export const authenticateApiKey = async ({
  authorizationHeader,
  isEnabledForUser,
  now,
}: {
  authorizationHeader: string | null;
  isEnabledForUser: (userId: string) => Promise<boolean>;
  now: Date;
}): Promise<ApiKeyAuthentication> => {
  const token = readBearerToken(authorizationHeader);
  if (token === null) {
    return { kind: "missing" };
  }
  if (!isWellFormedApiKey(token)) {
    return { kind: "malformed" };
  }

  const row = await getApiKeyByHash(hashApiKey(token));
  if (!row) {
    return { kind: "unknown" };
  }

  const status = deriveApiKeyStatus(row, now);
  if (status === "revoked" || status === "expired") {
    return { kind: status };
  }

  const owner = await getUserById(row.userId);
  if (!owner) {
    return { kind: "unknown" };
  }
  if (!owner.emailVerified) {
    return { kind: "email_not_verified" };
  }
  if (!(await isEnabledForUser(row.userId))) {
    return { kind: "disabled" };
  }

  return {
    kind: "authenticated",
    userId: row.userId,
    apiKey: {
      id: row.id,
      userId: row.userId,
      name: row.name,
      spendLimitMinor: row.spendLimitMinor,
    },
  };
};
