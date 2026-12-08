import { randomUUID } from "node:crypto";

import { createClient } from "redis";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { describeApiBudgetHoldBackend } from "@/server/modules/billing/__tests__/api-budget-holds-suite";
import {
  createApiBudgetHoldStore,
  createRedisHoldBackend,
  type RedisHoldClient,
} from "@/server/modules/billing/api-budget-holds";

/**
 * Runs the REAL reserve script against a real Redis server. Skipped (and shown
 * as skipped) unless `TEST_REDIS_URL` is set; CI sets it. The shared behaviour
 * suite is the one the unit tests run on the in-memory backend and a fake.
 */
const redisUrl = process.env.TEST_REDIS_URL;
const redisClient = redisUrl ? createClient({ url: redisUrl }) : null;

/** Adapts node-redis to the two commands the hold backend needs. */
const adapter: RedisHoldClient = {
  eval: async (script, keys, args) => {
    if (!redisClient) {
      throw new Error("TEST_REDIS_URL is not set");
    }
    return await redisClient.eval(script, { keys, arguments: args });
  },
  zrem: async (key, member) => {
    if (!redisClient) {
      throw new Error("TEST_REDIS_URL is not set");
    }
    return await redisClient.zRem(key, member);
  },
};

const holdKeysOf = (ids: string[]): string[] =>
  ids.flatMap((id) => [`api-holds:user:${id}`, `api-holds:key:${id}`]);

beforeAll(async () => {
  await redisClient?.connect();
});

afterAll(async () => {
  await redisClient?.quit();
});

describe.skipIf(!redisUrl)("API budget holds on a real Redis", () => {
  describeApiBudgetHoldBackend(
    "real Redis (the Lua script)",
    () => createRedisHoldBackend(adapter),
    {
      cleanup: async (ids) => {
        await redisClient?.del(holdKeysOf(ids));
      },
    }
  );

  it("expires each set at its longest hold, not at the last call's TTL", async () => {
    // Arrange
    const userId = randomUUID();
    const apiKeyId = randomUUID();
    const store = createApiBudgetHoldStore({
      backend: createRedisHoldBackend(adapter),
    });
    const reserveWithTtl = (ttlMs: number) =>
      store.reserve({
        userId,
        apiKeyId,
        wantedMinor: 100,
        minimumMinor: 1,
        accountAvailableMinor: 10_000,
        keyRemainingMinor: null,
        ttlMs,
      });

    // Act: a 15-minute hold, then a 2-minute one.
    await reserveWithTtl(900_000);
    await reserveWithTtl(120_000);

    // Assert: both sets live for about the longer one.
    for (const key of [
      `api-holds:user:${userId}`,
      `api-holds:key:${apiKeyId}`,
    ]) {
      const remainingMs = await redisClient?.pTTL(key);
      expect(remainingMs).toBeGreaterThan(600_000);
      expect(remainingMs).toBeLessThanOrEqual(900_000);
    }

    // Cleanup
    await redisClient?.del(holdKeysOf([userId, apiKeyId]));
  });
});
