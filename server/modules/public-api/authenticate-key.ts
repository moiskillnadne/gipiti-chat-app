import { deriveApiKeyStatus } from "@/server/modules/api-keys/api-key-status";
import { hashApiKey } from "@/server/modules/api-keys/hash-key";
import { isWellFormedApiKey } from "@/server/modules/api-keys/key-format";
import { getApiKeyByHash } from "@/server/modules/api-keys/queries/get-api-key-by-hash";
import type { DeadKeyCache } from "@/server/modules/public-api/dead-key-cache";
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

/** Refusals where no key row was found (or none was looked for). */
export type AnonymousKeyRefusal = "missing" | "malformed" | "unknown";

/** Refusals of a key that exists: whose it is goes to the request log. */
export type KnownKeyRefusal =
  | "revoked"
  | "expired"
  | "email_not_verified"
  | "disabled";

export type ApiKeyRefusal = AnonymousKeyRefusal | KnownKeyRefusal;

export type ApiKeyAuthentication =
  | { kind: "authenticated"; apiKey: AuthenticatedApiKey; userId: string }
  /** The caller's address spent its budget for key lookups; nothing was read. */
  | { kind: "lookup_limited"; retryAfterSeconds: number }
  | { kind: AnonymousKeyRefusal }
  /**
   * A refusal about a key that exists: whose it is (for the request log), its
   * option, and for `revoked` the stored reason (null for the other refusals).
   */
  | {
      kind: KnownKeyRefusal;
      apiKeyId: string;
      userId: string;
      shouldAnswerErrorsAsText: boolean;
      revokedReason: string | null;
    };

/** The answer of the injected step that guards the database lookup. */
export type LookupPermission =
  | { isAllowed: true }
  | { isAllowed: false; retryAfterSeconds: number };

/**
 * The one refusal that counts against the per-address budget of key lookups:
 * a well-formed key with no row. Only those lookups are unbounded (anyone can
 * make up hashes). `missing` and `malformed` cost no database work. A revoked
 * or expired key was a real key, so the lookups it can cost are bounded by
 * the keys that ever existed, and the dead-key cache answers its repeats; it
 * is not counted, so that a hosted client (a bot, an editor's backend)
 * holding a few users' stale keys does not get its address, and with it
 * every other user of that client, refused. The rest are about a live key.
 */
export const countsAgainstLookupBudget = (
  kind: ApiKeyAuthentication["kind"]
): boolean => kind === "unknown";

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
 * A key this instance already found revoked or expired is answered from
 * `deadKeys` with no I/O at all (both states are final). Otherwise
 * `checkLookupAllowed`, a step injected by the caller (the per-address
 * limiter), runs right before the lookup by hash, so `missing` and
 * `malformed` never reach it. The accepted cost: an address over its budget
 * is refused here even with a valid key, because the budget exists to bound
 * lookups of unknown hashes, not to guess-proof keys; only `unknown` keys
 * spend it (`countsAgainstLookupBudget`).
 *
 * The balance is not checked here: that is the budget step of the paid
 * endpoints. Never throws for bad input; a database failure does throw.
 */
export const authenticateApiKey = async ({
  authorizationHeader,
  isEnabledForUser,
  checkLookupAllowed,
  deadKeys,
  now,
}: {
  authorizationHeader: string | null;
  isEnabledForUser: (userId: string) => Promise<boolean>;
  checkLookupAllowed: () => Promise<LookupPermission>;
  deadKeys: DeadKeyCache;
  now: Date;
}): Promise<ApiKeyAuthentication> => {
  const token = readBearerToken(authorizationHeader);
  if (token === null) {
    return { kind: "missing" };
  }
  if (!isWellFormedApiKey(token)) {
    return { kind: "malformed" };
  }

  const keyHash = hashApiKey(token);
  const knownDeadKey = deadKeys.get(keyHash);
  if (knownDeadKey) {
    return { ...knownDeadKey };
  }

  const lookupPermission = await checkLookupAllowed();
  if (!lookupPermission.isAllowed) {
    return {
      kind: "lookup_limited",
      retryAfterSeconds: lookupPermission.retryAfterSeconds,
    };
  }

  const row = await getApiKeyByHash(keyHash);
  if (!row) {
    return { kind: "unknown" };
  }
  const { shouldAnswerErrorsAsText } = row;
  const keyIdentity = {
    apiKeyId: row.id,
    userId: row.userId,
    shouldAnswerErrorsAsText,
  };

  const status = deriveApiKeyStatus(row, now);
  if (status === "revoked" || status === "expired") {
    const deadKey = {
      kind: status,
      ...keyIdentity,
      revokedReason: row.revokedReason,
    };
    deadKeys.remember(keyHash, deadKey);
    return { ...deadKey };
  }

  const owner = await getUserById(row.userId);
  if (!owner) {
    return { kind: "unknown" };
  }
  if (!owner.emailVerified) {
    return {
      kind: "email_not_verified",
      ...keyIdentity,
      revokedReason: null,
    };
  }
  if (!(await isEnabledForUser(row.userId))) {
    return { kind: "disabled", ...keyIdentity, revokedReason: null };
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
