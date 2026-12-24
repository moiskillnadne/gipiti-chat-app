import { getUpstashClient } from "@/server/integrations/redis/client";

/**
 * What a user's running chat turns have taken and not been charged yet, so
 * that turns running at once do not each count on the whole balance. One hash
 * per user, one field per turn holding `<microUsd>:<expiresAtMs>`.
 *
 * Structured like `turn-slots.ts`: an atomic Redis backend and an in-memory
 * backend with the same semantics, the latter only when no Redis client
 * exists. It never breaks a turn: when the backend fails, a turn counts only
 * itself.
 */

type ClaimInput = {
  key: string;
  turnId: string;
  /** Spent by the turn and not yet charged, micro-USD. */
  spentMicroUsd: number;
  /** What the step about to run claims on top of what is spent, micro-USD. */
  stepClaimMicroUsd: number;
  /** What the balance pays for right now, micro-USD. */
  availableMicroUsd: number;
  ttlMs: number;
  nowMs: number;
};

type ClearInput = {
  key: string;
  turnId: string;
};

export type TurnSpendBackend = {
  /**
   * Atomically drops other turns' expired claims, writes this turn's claim and
   * returns the sum of the others'.
   */
  claim: (input: ClaimInput) => Promise<number>;
  clear: (input: ClearInput) => Promise<void>;
};

/** The two Upstash commands the Redis backend needs. */
export type RedisSpendClient = {
  eval: (script: string, keys: string[], args: string[]) => Promise<unknown>;
  hdel: (key: string, field: string) => Promise<unknown>;
};

export type TurnSpendClaim = Omit<ClaimInput, "key" | "nowMs"> & {
  userId: string;
};

export type TurnSpendLedger = {
  /** The amount claimed by the user's other turns, micro-USD. Never rejects. */
  claim: (input: TurnSpendClaim) => Promise<number>;
  /** Never rejects. */
  clear: (input: { userId: string; turnId: string }) => Promise<void>;
};

// KEYS[1] key; ARGV: turnId, now, spent, stepClaim, available, ttlMs.
// A turn claims what it has spent and what its running step may cost, but
// never more than the free money. `%.0f` keeps large integers out of exponent
// notation.
const CLAIM_SPEND_SCRIPT = `
local now = tonumber(ARGV[2])
local others = 0
local fields = redis.call('HGETALL', KEYS[1])
for index = 1, #fields, 2 do
  if fields[index] ~= ARGV[1] then
    local amount, expiresAt = string.match(fields[index + 1], '^(%d+):(%d+)$')
    if amount and tonumber(expiresAt) > now then
      others = others + tonumber(amount)
    else
      redis.call('HDEL', KEYS[1], fields[index])
    end
  end
end
local own = tonumber(ARGV[3])
local free = math.max(0, tonumber(ARGV[5]) - others - own)
own = own + math.min(free, tonumber(ARGV[4]))
redis.call('HSET', KEYS[1], ARGV[1], string.format('%.0f:%.0f', own, now + tonumber(ARGV[6])))
redis.call('PEXPIRE', KEYS[1], ARGV[6])
return others
`;

const spendKey = (userId: string): string => `turn-spend:${userId}`;

export const createRedisSpendBackend = (
  client: RedisSpendClient
): TurnSpendBackend => ({
  claim: async (input) => {
    const others = await client.eval(
      CLAIM_SPEND_SCRIPT,
      [input.key],
      [
        input.turnId,
        String(input.nowMs),
        String(input.spentMicroUsd),
        String(input.stepClaimMicroUsd),
        String(input.availableMicroUsd),
        String(input.ttlMs),
      ]
    );
    return Number(others);
  },
  clear: async ({ key, turnId }) => {
    await client.hdel(key, turnId);
  },
});

type MemoryClaim = { amountMicroUsd: number; expiresAtMs: number };

/** Per-process backend with the same semantics as the Redis one. */
export const createMemorySpendBackend = (): TurnSpendBackend => {
  // key → (turn id → claim)
  const claimsByKey = new Map<string, Map<string, MemoryClaim>>();

  // Synchronous, so read-and-write cannot interleave within the process.
  const writeClaim = (input: ClaimInput): number => {
    const claims = claimsByKey.get(input.key) ?? new Map();
    claimsByKey.set(input.key, claims);
    let others = 0;
    for (const [turnId, claim] of claims) {
      if (turnId === input.turnId) {
        continue;
      }
      if (claim.expiresAtMs > input.nowMs) {
        others += claim.amountMicroUsd;
      } else {
        claims.delete(turnId);
      }
    }
    const free = Math.max(
      0,
      input.availableMicroUsd - others - input.spentMicroUsd
    );
    claims.set(input.turnId, {
      amountMicroUsd:
        input.spentMicroUsd + Math.min(free, input.stepClaimMicroUsd),
      expiresAtMs: input.nowMs + input.ttlMs,
    });
    return others;
  };

  return {
    claim: (input) => Promise.resolve(writeClaim(input)),
    clear: ({ key, turnId }) => {
      const claims = claimsByKey.get(key);
      claims?.delete(turnId);
      if (claims?.size === 0) {
        claimsByKey.delete(key);
      }
      return Promise.resolve();
    },
  };
};

export const createTurnSpendLedger = ({
  backend,
  now = Date.now,
}: {
  backend: TurnSpendBackend;
  now?: () => number;
}): TurnSpendLedger => ({
  claim: async ({ userId, ...claim }) => {
    try {
      return await backend.claim({
        ...claim,
        key: spendKey(userId),
        nowMs: now(),
      });
    } catch (error) {
      console.warn("[turn-budget] ledger unavailable", { userId, error });
      return 0;
    }
  },
  clear: async ({ userId, turnId }) => {
    try {
      await backend.clear({ key: spendKey(userId), turnId });
    } catch (error) {
      // The claim expires with its TTL.
      console.warn("[turn-budget] ledger unavailable", { userId, error });
    }
  },
});

let defaultLedger: TurnSpendLedger | undefined;

export const getTurnSpendLedger = (): TurnSpendLedger => {
  if (defaultLedger) {
    return defaultLedger;
  }
  const client = getUpstashClient();
  defaultLedger = createTurnSpendLedger({
    backend: client
      ? createRedisSpendBackend(client)
      : createMemorySpendBackend(),
  });
  return defaultLedger;
};
