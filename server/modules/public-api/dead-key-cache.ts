/**
 * A key that can never work again, whose it was (for the request log), its
 * "errors as answer" option and, for a revoked key, why. None of these can
 * change once the key is dead: a revoked or expired key cannot be edited.
 */
export type DeadKey = {
  kind: "revoked" | "expired";
  apiKeyId: string;
  userId: string;
  shouldAnswerErrorsAsText: boolean;
  revokedReason: string | null;
};

export type DeadKeyCache = {
  /** The dead key with this hash, or undefined when this instance has not seen it. */
  get: (keyHash: string) => DeadKey | undefined;
  remember: (keyHash: string, deadKey: DeadKey) => void;
};

/**
 * Entries one server instance keeps. An entry is a 64-character hash, a
 * few short strings and a boolean, so the cache stays around a megabyte at most.
 */
export const DEAD_KEY_CACHE_MAX_ENTRIES = 5000;

/**
 * Remembers, per server instance, the hashes of keys found revoked or
 * expired, so a client that keeps sending one (a hosted client such as a bot
 * that still holds a user's old key) costs one database lookup per instance
 * instead of one per request.
 *
 * Correct forever because both states are final: no code path un-revokes a
 * key, and an expired key can no longer be edited (`updateApiKeyOfUser`
 * refuses it). Only rows that existed get in, so random hashes cannot fill
 * it; the oldest entry is dropped once it is full.
 */
export const createDeadKeyCache = (
  maxEntries = DEAD_KEY_CACHE_MAX_ENTRIES
): DeadKeyCache => {
  // A Map iterates in insertion order, so its first key is the oldest.
  const entries = new Map<string, DeadKey>();

  return {
    get: (keyHash) => entries.get(keyHash),
    remember: (keyHash, deadKey) => {
      if (entries.has(keyHash)) {
        return;
      }
      if (entries.size >= maxEntries) {
        const oldestHash = entries.keys().next().value;
        if (oldestHash !== undefined) {
          entries.delete(oldestHash);
        }
      }
      entries.set(keyHash, deadKey);
    },
  };
};

/** The instance's cache, shared by every public API request. */
export const sharedDeadKeyCache: DeadKeyCache = createDeadKeyCache();
