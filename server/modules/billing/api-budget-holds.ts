import { getUpstashClient } from "@/server/integrations/redis/client";

/**
 * Money held for requests that are in flight through API keys. A hold is the
 * worst-case cost of a request, taken before it is forwarded and released after
 * its charge is written, so N parallel requests cannot each spend the whole
 * balance, and a key's monthly limit counts what is still running.
 *
 * Structured like `turn-slots.ts`: an atomic Redis backend, an in-memory backend
 * with the same semantics, and a store that falls back to memory for a request
 * when Redis fails.
 */

/** Which side had too little free money for the minimum. */
export type ApiBudgetShortSide = "account" | "key";

type ReserveHoldInput = {
  userId: string;
  apiKeyId: string;
  holdId: string;
  /** The most the request may cost, in minor units. */
  wantedMinor: number;
  /** The least worth holding: below it nothing is written. */
  minimumMinor: number;
  /** The account's spendable balance, in minor units. */
  accountAvailableMinor: number;
  /** What the key may still spend this month; null when it has no limit. */
  keyRemainingMinor: number | null;
  ttlMs: number;
  nowMs: number;
};

type ReleaseHoldInput = {
  userId: string;
  apiKeyId: string;
  holdId: string;
  heldMinor: number;
};

export type BackendReserveResult =
  | { kind: "held"; heldMinor: number }
  | { kind: "short"; side: ApiBudgetShortSide; freeMinor: number };

export type ApiBudgetHoldBackend = {
  /** Atomically drops expired holds and holds `min(wanted, free)` or nothing. */
  reserve: (input: ReserveHoldInput) => Promise<BackendReserveResult>;
  release: (input: ReleaseHoldInput) => Promise<void>;
};

/** The two Upstash commands the Redis backend needs (as for turn slots). */
export type RedisHoldClient = {
  eval: (script: string, keys: string[], args: string[]) => Promise<unknown>;
  zrem: (key: string, member: string) => Promise<unknown>;
};

type StoreReserveInput = Omit<ReserveHoldInput, "holdId" | "nowMs">;

export type StoreReserveResult =
  | {
      kind: "held";
      heldMinor: number;
      /** Idempotent, never rejects. */
      release: () => Promise<void>;
    }
  | { kind: "short"; side: ApiBudgetShortSide; freeMinor: number };

type ApiBudgetHoldStoreOptions = {
  primary: ApiBudgetHoldBackend;
  /** Used when the primary backend fails, for the request that hit the failure. */
  fallback: ApiBudgetHoldBackend;
  now?: () => number;
  generateHoldId?: () => string;
};

const STATUS_HELD = 0;
const STATUS_ACCOUNT_SHORT = 1;
const STATUS_KEY_SHORT = 2;

// Two sorted sets, one per account and one per key: member = `<holdId>:<minor>`,
// score = expiry (ms). The amount lives in the member so the script can sum
// holds without a second lookup.
// KEYS[1] account set, KEYS[2] key set.
// ARGV: now, wanted, minimum, accountAvailable, hasKeyLimit (1/0), keyRemaining,
//       holdId, ttlMs.
// Returns {status, amount}: 0 held (amount held), 1 account short (free amount),
// 2 key short (free amount). All amounts are integers.
const RESERVE_HOLD_SCRIPT = `
local now = tonumber(ARGV[1])
local wanted = tonumber(ARGV[2])
local minimum = tonumber(ARGV[3])
local accountAvailable = tonumber(ARGV[4])
local hasKeyLimit = ARGV[5] == '1'
local keyRemaining = tonumber(ARGV[6])
local ttlMs = tonumber(ARGV[8])

local function liveHoldsTotal(key)
  redis.call('ZREMRANGEBYSCORE', key, '-inf', now)
  local total = 0
  for _, member in ipairs(redis.call('ZRANGE', key, 0, -1)) do
    total = total + tonumber(string.match(member, ':(%d+)$'))
  end
  return total
end

local accountFree = accountAvailable - liveHoldsTotal(KEYS[1])
local keyHolds = liveHoldsTotal(KEYS[2])

if accountFree < minimum then
  return {${STATUS_ACCOUNT_SHORT}, math.max(0, accountFree)}
end

local free = accountFree
if hasKeyLimit then
  local keyFree = keyRemaining - keyHolds
  if keyFree < minimum then
    return {${STATUS_KEY_SHORT}, math.max(0, keyFree)}
  end
  free = math.min(free, keyFree)
end

local held = math.min(wanted, free)
local member = ARGV[7] .. ':' .. string.format('%d', held)
local expiresAt = now + ttlMs
redis.call('ZADD', KEYS[1], expiresAt, member)
redis.call('ZADD', KEYS[2], expiresAt, member)
redis.call('PEXPIRE', KEYS[1], ttlMs)
redis.call('PEXPIRE', KEYS[2], ttlMs)
return {${STATUS_HELD}, held}
`;

const accountHoldsKey = (userId: string): string => `api-holds:user:${userId}`;
const keyHoldsKey = (apiKeyId: string): string => `api-holds:key:${apiKeyId}`;
const holdMember = (holdId: string, heldMinor: number): string =>
  `${holdId}:${heldMinor}`;

const toReserveResult = (rawResult: unknown): BackendReserveResult => {
  if (!Array.isArray(rawResult) || rawResult.length < 2) {
    throw new Error("Unexpected reply of the API budget reserve script");
  }
  const status = Number(rawResult[0]);
  const amount = Number(rawResult[1]);
  if (status === STATUS_HELD) {
    return { kind: "held", heldMinor: amount };
  }
  if (status === STATUS_ACCOUNT_SHORT || status === STATUS_KEY_SHORT) {
    return {
      kind: "short",
      side: status === STATUS_ACCOUNT_SHORT ? "account" : "key",
      freeMinor: amount,
    };
  }
  throw new Error(
    `Unexpected status of the API budget reserve script: ${status}`
  );
};

export const createRedisHoldBackend = (
  client: RedisHoldClient
): ApiBudgetHoldBackend => ({
  reserve: async (input) => {
    const rawResult = await client.eval(
      RESERVE_HOLD_SCRIPT,
      [accountHoldsKey(input.userId), keyHoldsKey(input.apiKeyId)],
      [
        String(input.nowMs),
        String(input.wantedMinor),
        String(input.minimumMinor),
        String(input.accountAvailableMinor),
        input.keyRemainingMinor === null ? "0" : "1",
        String(input.keyRemainingMinor ?? 0),
        input.holdId,
        String(input.ttlMs),
      ]
    );
    return toReserveResult(rawResult);
  },
  release: async ({ userId, apiKeyId, holdId, heldMinor }) => {
    const member = holdMember(holdId, heldMinor);
    await Promise.all([
      client.zrem(accountHoldsKey(userId), member),
      client.zrem(keyHoldsKey(apiKeyId), member),
    ]);
  },
});

/** Per-process backend with the same semantics as the Redis one. */
export const createMemoryHoldBackend = (): ApiBudgetHoldBackend => {
  // set key → (member → expiry ms)
  const holdsBySet = new Map<string, Map<string, number>>();

  const liveHoldsTotal = (setKey: string, nowMs: number): number => {
    const holds = holdsBySet.get(setKey);
    if (!holds) {
      return 0;
    }
    let total = 0;
    for (const [member, expiresAt] of holds) {
      if (expiresAt <= nowMs) {
        holds.delete(member);
      } else {
        total += Number(member.slice(member.lastIndexOf(":") + 1));
      }
    }
    return total;
  };

  const addHold = (setKey: string, member: string, expiresAt: number): void => {
    const holds = holdsBySet.get(setKey) ?? new Map<string, number>();
    holds.set(member, expiresAt);
    holdsBySet.set(setKey, holds);
  };

  const dropHold = (setKey: string, member: string): void => {
    const holds = holdsBySet.get(setKey);
    holds?.delete(member);
    if (holds?.size === 0) {
      holdsBySet.delete(setKey);
    }
  };

  // Synchronous, so check-and-hold cannot interleave within the process.
  const reserveNow = (input: ReserveHoldInput): BackendReserveResult => {
    const accountSet = accountHoldsKey(input.userId);
    const keySet = keyHoldsKey(input.apiKeyId);
    const accountFree =
      input.accountAvailableMinor - liveHoldsTotal(accountSet, input.nowMs);
    const keyHolds = liveHoldsTotal(keySet, input.nowMs);

    if (accountFree < input.minimumMinor) {
      return {
        kind: "short",
        side: "account",
        freeMinor: Math.max(0, accountFree),
      };
    }

    let free = accountFree;
    if (input.keyRemainingMinor !== null) {
      const keyFree = input.keyRemainingMinor - keyHolds;
      if (keyFree < input.minimumMinor) {
        return { kind: "short", side: "key", freeMinor: Math.max(0, keyFree) };
      }
      free = Math.min(free, keyFree);
    }

    const heldMinor = Math.min(input.wantedMinor, free);
    const member = holdMember(input.holdId, heldMinor);
    const expiresAt = input.nowMs + input.ttlMs;
    addHold(accountSet, member, expiresAt);
    addHold(keySet, member, expiresAt);
    return { kind: "held", heldMinor };
  };

  return {
    reserve: (input) => Promise.resolve(reserveNow(input)),
    release: ({ userId, apiKeyId, holdId, heldMinor }) => {
      const member = holdMember(holdId, heldMinor);
      dropHold(accountHoldsKey(userId), member);
      dropHold(keyHoldsKey(apiKeyId), member);
      return Promise.resolve();
    },
  };
};

/**
 * Holds money for API requests. A Redis failure on reserve neither lets the
 * request through unchecked nor blocks it: that request is held on the fallback
 * (in-memory) backend instead, which is exact within one process.
 */
export const createApiBudgetHoldStore = ({
  primary,
  fallback,
  now = Date.now,
  generateHoldId = () => crypto.randomUUID(),
}: ApiBudgetHoldStoreOptions) => {
  const reserve = async (
    input: StoreReserveInput
  ): Promise<StoreReserveResult> => {
    const holdInput: ReserveHoldInput = {
      ...input,
      holdId: generateHoldId(),
      nowMs: now(),
    };

    let holder = primary;
    let result: BackendReserveResult;
    try {
      result = await primary.reserve(holdInput);
    } catch (error) {
      console.error("[api-budget] reserve failed, using in-memory holds", {
        userId: input.userId,
        apiKeyId: input.apiKeyId,
        error,
      });
      holder = fallback;
      result = await fallback.reserve(holdInput);
    }
    if (result.kind === "short") {
      return result;
    }

    const heldOn = holder;
    const { heldMinor } = result;
    let releasePromise: Promise<void> | undefined;
    const release = (): Promise<void> => {
      releasePromise ??= (async () => {
        try {
          await heldOn.release({
            userId: input.userId,
            apiKeyId: input.apiKeyId,
            holdId: holdInput.holdId,
            heldMinor,
          });
        } catch (error) {
          // The hold expires with its TTL; a failed release must not break the
          // request that is finishing.
          console.error("[api-budget] release failed", {
            userId: input.userId,
            apiKeyId: input.apiKeyId,
            error,
          });
        }
      })();
      return releasePromise;
    };

    return { kind: "held", heldMinor, release };
  };

  return { reserve };
};

export type ApiBudgetHoldStore = ReturnType<typeof createApiBudgetHoldStore>;

let defaultStore: ApiBudgetHoldStore | undefined;

/** The process-wide store: Redis when configured, memory otherwise. */
export const getDefaultApiBudgetHoldStore = (): ApiBudgetHoldStore => {
  if (defaultStore) {
    return defaultStore;
  }
  const fallback = createMemoryHoldBackend();
  const client = getUpstashClient();
  defaultStore = createApiBudgetHoldStore({
    primary: client ? createRedisHoldBackend(client) : fallback,
    fallback,
  });
  return defaultStore;
};
