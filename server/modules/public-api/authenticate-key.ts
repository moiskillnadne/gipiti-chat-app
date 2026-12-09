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
  /** The key's option: a refusal is answered as a normal model answer. */
  shouldAnswerErrorsAsText: boolean;
};

export type ApiKeyRefusal =
  | "missing"
  | "malformed"
  | "unknown"
  | "revoked"
  | "expired"
  | "email_not_verified"
  | "disabled";

/** Refusals about a key that was found: its row is known, so its option is. */
export type KnownKeyRefusal = Extract<
  ApiKeyRefusal,
  "revoked" | "expired" | "email_not_verified" | "disabled"
>;

export type ApiKeyAuthentication =
  | { kind: "authenticated"; apiKey: AuthenticatedApiKey; userId: string }
  /** The caller's address spent its budget for key lookups; nothing was read. */
  | { kind: "lookup_limited"; retryAfterSeconds: number }
  /**
   * A refusal about a key that exists. Carries its option, and for `revoked`
   * the stored reason (null for the other refusals).
   */
  | {
      kind: KnownKeyRefusal;
      shouldAnswerErrorsAsText: boolean;
      revokedReason: string | null;
    }
  | { kind: Exclude<ApiKeyRefusal, KnownKeyRefusal> };

/** The answer of the injected step that guards the database lookup. */
export type LookupPermission =
  | { isAllowed: true }
  | { isAllowed: false; retryAfterSeconds: number };

/**
 * Refusals that count against the per-address budget of key lookups: a
 * well-formed key that cost a lookup and did not work. `missing` and
 * `malformed` cost no database work and are never counted; the others are
 * about an account whose key is genuine.
 */
export const isBadKeyRefusal = (kind: ApiKeyAuthentication["kind"]): boolean =>
  kind === "unknown" || kind === "revoked" || kind === "expired";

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
 * which the caller passes in (this module may not import the flag). The held
 * subscription is checked by the caller after the rate limits
 * (`authenticatePublicRequest`).
 *
 * `checkLookupAllowed` is a step injected by the caller (the per-address
 * limiter): it runs only for a well-formed key, right before the lookup by
 * hash, so `missing` and `malformed` never reach it. The accepted cost: an
 * address over its budget is refused here even with a valid key, because the
 * budget exists to bound lookups of unknown hashes, not to guess-proof keys.
 *
 * The balance is not checked here: that is the budget step of the paid
 * endpoints. Never throws for bad input; a database failure does throw.
 */
export const authenticateApiKey = async ({
  authorizationHeader,
  isEnabledForUser,
  checkLookupAllowed,
  now,
}: {
  authorizationHeader: string | null;
  isEnabledForUser: (userId: string) => Promise<boolean>;
  checkLookupAllowed: () => Promise<LookupPermission>;
  now: Date;
}): Promise<ApiKeyAuthentication> => {
  const token = readBearerToken(authorizationHeader);
  if (token === null) {
    return { kind: "missing" };
  }
  if (!isWellFormedApiKey(token)) {
    return { kind: "malformed" };
  }

  const lookupPermission = await checkLookupAllowed();
  if (!lookupPermission.isAllowed) {
    return {
      kind: "lookup_limited",
      retryAfterSeconds: lookupPermission.retryAfterSeconds,
    };
  }

  const row = await getApiKeyByHash(hashApiKey(token));
  if (!row) {
    return { kind: "unknown" };
  }

  const status = deriveApiKeyStatus(row, now);
  const { shouldAnswerErrorsAsText } = row;
  if (status === "revoked" || status === "expired") {
    return {
      kind: status,
      shouldAnswerErrorsAsText,
      revokedReason: row.revokedReason,
    };
  }

  const owner = await getUserById(row.userId);
  if (!owner) {
    return { kind: "unknown" };
  }
  if (!owner.emailVerified) {
    return {
      kind: "email_not_verified",
      shouldAnswerErrorsAsText,
      revokedReason: null,
    };
  }
  if (!(await isEnabledForUser(row.userId))) {
    return { kind: "disabled", shouldAnswerErrorsAsText, revokedReason: null };
  }

  return {
    kind: "authenticated",
    userId: row.userId,
    apiKey: {
      id: row.id,
      userId: row.userId,
      name: row.name,
      spendLimitMinor: row.spendLimitMinor,
      shouldAnswerErrorsAsText,
    },
  };
};
