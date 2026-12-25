import { getUpstashClient } from "@/server/integrations/redis/client";

/**
 * What a user's running chat turns have taken and not been charged yet, so
 * that turns running at once do not each count on the whole balance. One hash
 * per user, one field per turn holding `<expected>:<ceiling>:<expiresAtMs>`,
 * in micro-USD. The expected claim is what the turn will likely spend, the
 * ceiling claim is what its running step may spend at most.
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
  /** What the step about to run is expected to cost, micro-USD. */
  expectedStepMicroUsd: number;
  /** The most the step about to run may cost, micro-USD. */
  ceilingStepMicroUsd: number;
  /** What the balance pays for right now, micro-USD. */
  availableMicroUsd: number;
  ttlMs: number;
  nowMs: number;
};

/** The sums of the other turns' two claims, micro-USD. */
export type OtherTurnsClaims = {
  expectedMicroUsd: number;
  ceilingMicroUsd: number;
};

export const NO_OTHER_CLAIMS: OtherTurnsClaims = {
  expectedMicroUsd: 0,
  ceilingMicroUsd: 0,
};

type ClearInput = {
  key: string;
  turnId: string;
};

export type TurnSpendBackend = {
  /**
   * Atomically drops other turns' expired claims, writes this turn's claim and
   * returns the sums of the others'.
   */
  claim: (input: ClaimInput) => Promise<OtherTurnsClaims>;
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
  /** What the user's other turns claim. Never rejects. */
  claim: (input: TurnSpendClaim) => Promise<OtherTurnsClaims>;
  /** Never rejects. */
  clear: (input: { userId: string; turnId: string }) => Promise<void>;
};

// KEYS[1] key; ARGV: turnId, now, spent, expectedStep, ceilingStep, available,
// ttlMs. A turn claims what it has spent and what its running step may cost,
// but never more than the money the matching claims of the others leave free.
// `%.0f` keeps large integers out of exponent notation.
const CLAIM_SPEND_SCRIPT = `
local now = tonumber(ARGV[2])
local othersExpected = 0
local othersCeiling = 0
local fields = redis.call('HGETALL', KEYS[1])
for index = 1, #fields, 2 do
  if fields[index] ~= ARGV[1] then
    local expected, ceiling, expiresAt =
      string.match(fields[index + 1], '^(%d+):(%d+):(%d+)$')
    if expected and tonumber(expiresAt) > now then
      othersExpected = othersExpected + tonumber(expected)
      othersCeiling = othersCeiling + tonumber(ceiling)
    else
      redis.call('HDEL', KEYS[1], fields[index])
    end
  end
end
local spent = tonumber(ARGV[3])
local available = tonumber(ARGV[6])
local function claimed(others, step)
  return spent + math.min(math.max(0, available - others - spent), step)
end
redis.call('HSET', KEYS[1], ARGV[1], string.format('%.0f:%.0f:%.0f',
  claimed(othersExpected, tonumber(ARGV[4])),
  claimed(othersCeiling, tonumber(ARGV[5])),
  now + tonumber(ARGV[7])))
redis.call('PEXPIRE', KEYS[1], ARGV[7])
return { othersExpected, othersCeiling }
`;

const spendKey = (userId: string): string => `turn-spend:${userId}`;

const parseOtherClaims = (reply: unknown): OtherTurnsClaims => {
  if (!(Array.isArray(reply) && reply.length === 2)) {
    throw new TypeError("Unexpected reply of the turn spend script");
  }
  return {
    expectedMicroUsd: Number(reply[0]),
    ceilingMicroUsd: Number(reply[1]),
  };
};

export const createRedisSpendBackend = (
  client: RedisSpendClient
): TurnSpendBackend => ({
  claim: async (input) => {
    const reply = await client.eval(
      CLAIM_SPEND_SCRIPT,
      [input.key],
      [
        input.turnId,
        String(input.nowMs),
        String(input.spentMicroUsd),
        String(input.expectedStepMicroUsd),
        String(input.ceilingStepMicroUsd),
        String(input.availableMicroUsd),
        String(input.ttlMs),
      ]
    );
    return parseOtherClaims(reply);
  },
  clear: async ({ key, turnId }) => {
    await client.hdel(key, turnId);
  },
});

type MemoryClaim = {
  expectedMicroUsd: number;
  ceilingMicroUsd: number;
  expiresAtMs: number;
};

/** Per-process backend with the same semantics as the Redis one. */
export const createMemorySpendBackend = (): TurnSpendBackend => {
  // key → (turn id → claim)
  const claimsByKey = new Map<string, Map<string, MemoryClaim>>();

  // Synchronous, so read-and-write cannot interleave within the process.
  const writeClaim = (input: ClaimInput): OtherTurnsClaims => {
    const claims = claimsByKey.get(input.key) ?? new Map();
    claimsByKey.set(input.key, claims);
    const others = { ...NO_OTHER_CLAIMS };
    for (const [turnId, claim] of claims) {
      if (turnId === input.turnId) {
        continue;
      }
      if (claim.expiresAtMs > input.nowMs) {
        others.expectedMicroUsd += claim.expectedMicroUsd;
        others.ceilingMicroUsd += claim.ceilingMicroUsd;
      } else {
        claims.delete(turnId);
      }
    }
    const claimed = (othersMicroUsd: number, stepMicroUsd: number): number => {
      const free = Math.max(
        0,
        input.availableMicroUsd - othersMicroUsd - input.spentMicroUsd
      );
      return input.spentMicroUsd + Math.min(free, stepMicroUsd);
    };
    claims.set(input.turnId, {
      expectedMicroUsd: claimed(
        others.expectedMicroUsd,
        input.expectedStepMicroUsd
      ),
      ceilingMicroUsd: claimed(
        others.ceilingMicroUsd,
        input.ceilingStepMicroUsd
      ),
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
      return NO_OTHER_CLAIMS;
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
