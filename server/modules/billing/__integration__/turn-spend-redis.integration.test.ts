import { randomUUID } from "node:crypto";

import { createClient } from "redis";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  createRedisSpendBackend,
  createTurnSpendLedger,
  type RedisSpendClient,
  type TurnSpendClaim,
} from "@/server/modules/billing/turn-spend";

/**
 * Runs the REAL claim script against a real Redis server. Skipped (and shown as
 * skipped) unless `TEST_REDIS_URL` is set; CI sets it.
 */
const redisUrl = process.env.TEST_REDIS_URL;
const redisClient = redisUrl ? createClient({ url: redisUrl }) : null;

const getClient = (): NonNullable<typeof redisClient> => {
  if (!redisClient) {
    throw new Error("TEST_REDIS_URL is not set");
  }
  return redisClient;
};

/** Adapts node-redis to the two commands the spend backend needs. */
const adapter: RedisSpendClient = {
  eval: async (script, keys, args) =>
    await getClient().eval(script, { keys, arguments: args }),
  hdel: async (key, field) => await getClient().hDel(key, field),
};

const userIds: string[] = [];

const newUserId = (): string => {
  const userId = randomUUID();
  userIds.push(userId);
  return userId;
};

const claimOf = (
  overrides: Partial<TurnSpendClaim> & { userId: string; turnId: string }
): TurnSpendClaim => ({
  spentMicroUsd: 0,
  stepClaimMicroUsd: 0,
  availableMicroUsd: 1000,
  ttlMs: 800_000,
  ...overrides,
});

beforeAll(async () => {
  await redisClient?.connect();
});

afterEach(async () => {
  for (const userId of userIds.splice(0)) {
    await redisClient?.del(`turn-spend:${userId}`);
  }
});

afterAll(async () => {
  await redisClient?.quit();
});

describe.skipIf(!redisUrl)("turn spend ledger on a real Redis", () => {
  const ledger = createTurnSpendLedger({
    backend: createRedisSpendBackend(adapter),
  });

  it("sums the other turns and claims a step up to the free money", async () => {
    // Arrange
    const userId = newUserId();
    await ledger.claim(claimOf({ userId, turnId: "a", spentMicroUsd: 100 }));

    // Act
    const seenByB = await ledger.claim(
      claimOf({
        userId,
        turnId: "b",
        spentMicroUsd: 50,
        stepClaimMicroUsd: 5000,
      })
    );
    const seenByA = await ledger.claim(
      claimOf({ userId, turnId: "a", spentMicroUsd: 100 })
    );

    // Assert: b spent 50 and claimed the remaining 850.
    expect(seenByB).toBe(100);
    expect(seenByA).toBe(900);
  });

  it("claims the step on top of what is spent", async () => {
    const userId = newUserId();
    await ledger.claim(
      claimOf({
        userId,
        turnId: "a",
        spentMicroUsd: 100,
        stepClaimMicroUsd: 300,
      })
    );

    expect(await ledger.claim(claimOf({ userId, turnId: "b" }))).toBe(400);
  });

  it("keeps large amounts exact", async () => {
    const userId = newUserId();
    const amount = 123_456_789_012_345;
    await ledger.claim(claimOf({ userId, turnId: "a", spentMicroUsd: amount }));

    expect(await ledger.claim(claimOf({ userId, turnId: "b" }))).toBe(amount);
  });

  it("drops cleared and expired claims, and expires the hash", async () => {
    // Arrange
    const userId = newUserId();
    const clock = { now: 0 };
    const timed = createTurnSpendLedger({
      backend: createRedisSpendBackend(adapter),
      now: () => clock.now,
    });
    await timed.claim(claimOf({ userId, turnId: "a", spentMicroUsd: 100 }));
    await timed.claim(claimOf({ userId, turnId: "b", spentMicroUsd: 30 }));

    // Act
    await timed.clear({ userId, turnId: "a" });
    const afterClear = await timed.claim(claimOf({ userId, turnId: "c" }));
    clock.now = 800_000;
    const afterExpiry = await timed.claim(claimOf({ userId, turnId: "d" }));

    // Assert
    expect(afterClear).toBe(30);
    expect(afterExpiry).toBe(0);
    expect(await getClient().hKeys(`turn-spend:${userId}`)).toEqual(["d"]);
    expect(await getClient().pTTL(`turn-spend:${userId}`)).toBeGreaterThan(0);
  });
});
