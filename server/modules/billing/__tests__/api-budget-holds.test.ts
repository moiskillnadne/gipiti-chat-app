import { describe, expect, it, vi } from "vitest";

import {
  createApiBudgetHoldStore,
  createMemoryHoldBackend,
  createRedisHoldBackend,
  type RedisHoldClient,
} from "../api-budget-holds";
import { describeApiBudgetHoldBackend } from "./api-budget-holds-suite";

const TTL_MS = 600_000;
const USER_ID = "user-1";
const KEY_ID = "key-1";

/**
 * A fake of the Upstash client that mirrors the script's documented contract
 * (argument positions, sorted sets named by KEYS, the `{status, amount}` reply,
 * and the expiry of a whole set at its largest score) in JavaScript. It does NOT
 * execute the Lua: it checks that the backend wires the arguments and decodes
 * the reply correctly. The real script runs in the integration test against a
 * real Redis (`TEST_REDIS_URL`).
 */
const createFakeRedis = (): RedisHoldClient => {
  const sets = new Map<string, Map<string, number>>();
  const setExpiresAt = new Map<string, number>();
  const amountOf = (member: string): number =>
    Number(member.slice(member.lastIndexOf(":") + 1));

  const liveSet = (key: string, nowMs: number): Map<string, number> => {
    // Redis deletes a whole key when its expiry has passed.
    if ((setExpiresAt.get(key) ?? Number.POSITIVE_INFINITY) <= nowMs) {
      sets.delete(key);
      setExpiresAt.delete(key);
    }
    const set = sets.get(key) ?? new Map<string, number>();
    sets.set(key, set);
    return set;
  };
  const liveTotal = (key: string, nowMs: number): number => {
    const set = liveSet(key, nowMs);
    let total = 0;
    for (const [member, expiresAt] of set) {
      if (expiresAt <= nowMs) {
        set.delete(member);
      } else {
        total += amountOf(member);
      }
    }
    return total;
  };

  return {
    eval: (_script, keys, args) => {
      const [
        now,
        wanted,
        minimum,
        available,
        hasLimit,
        remaining,
        holdId,
        ttl,
      ] = args;
      const nowMs = Number(now);
      const accountFree = Number(available) - liveTotal(keys[0], nowMs);
      const keyHolds = liveTotal(keys[1], nowMs);
      if (accountFree < Number(minimum)) {
        return Promise.resolve([1, Math.max(0, accountFree)]);
      }
      let free = accountFree;
      if (hasLimit === "1") {
        const keyFree = Number(remaining) - keyHolds;
        if (keyFree < Number(minimum)) {
          return Promise.resolve([2, Math.max(0, keyFree)]);
        }
        free = Math.min(free, keyFree);
      }
      const held = Math.min(Number(wanted), free);
      const member = `${holdId}:${held}`;
      for (const key of keys) {
        const set = liveSet(key, nowMs);
        set.set(member, nowMs + Number(ttl));
        // PEXPIREAT at the largest score, as the script does.
        setExpiresAt.set(key, Math.max(...set.values()));
      }
      return Promise.resolve([0, held]);
    },
    zrem: (key, member) => {
      sets.get(key)?.delete(member);
      return Promise.resolve(1);
    },
  };
};

describeApiBudgetHoldBackend("in-memory", () => createMemoryHoldBackend());
describeApiBudgetHoldBackend("Redis (faked client)", () =>
  createRedisHoldBackend(createFakeRedis())
);

const baseInput = {
  userId: USER_ID,
  apiKeyId: KEY_ID,
  wantedMinor: 700,
  minimumMinor: 100,
  accountAvailableMinor: 5000,
  keyRemainingMinor: null,
  ttlMs: TTL_MS,
};

describe("API budget hold store", () => {
  it("passes the Lua script the account and key sets and the documented arguments", async () => {
    // Arrange
    const evalMock = vi.fn().mockResolvedValue([0, 700]);
    const store = createApiBudgetHoldStore({
      backend: createRedisHoldBackend({ eval: evalMock, zrem: vi.fn() }),
      now: () => 1000,
      generateHoldId: () => "hold-9",
    });

    // Act
    await store.reserve({ ...baseInput, keyRemainingMinor: 2500 });

    // Assert
    const [script, keys, args] = evalMock.mock.calls[0];
    expect(script).toContain("ZREMRANGEBYSCORE");
    expect(script).toContain("ZADD");
    expect(script).toContain("PEXPIREAT");
    expect(script).not.toContain("'PEXPIRE'");
    expect(keys).toEqual(["api-holds:user:user-1", "api-holds:key:key-1"]);
    expect(args).toEqual([
      "1000",
      "700",
      "100",
      "5000",
      "1",
      "2500",
      "hold-9",
      String(TTL_MS),
    ]);
  });

  it("sends a key without a limit as a flag, not as a number", async () => {
    const evalMock = vi.fn().mockResolvedValue([0, 700]);
    const store = createApiBudgetHoldStore({
      backend: createRedisHoldBackend({ eval: evalMock, zrem: vi.fn() }),
    });

    await store.reserve(baseInput);

    const [, , args] = evalMock.mock.calls[0];
    expect(args[4]).toBe("0");
  });

  it("releases by removing the same member from both sets", async () => {
    const zremMock = vi.fn().mockResolvedValue(1);
    const store = createApiBudgetHoldStore({
      backend: createRedisHoldBackend({
        eval: vi.fn().mockResolvedValue([0, 700]),
        zrem: zremMock,
      }),
      generateHoldId: () => "hold-9",
    });
    const result = await store.reserve(baseInput);

    if (result.kind === "held") {
      await result.release();
    }

    expect(zremMock).toHaveBeenCalledWith(
      "api-holds:user:user-1",
      "hold-9:700"
    );
    expect(zremMock).toHaveBeenCalledWith("api-holds:key:key-1", "hold-9:700");
  });

  it("reports unavailable, and holds nothing, when Redis fails", async () => {
    const logError = vi.spyOn(console, "error").mockImplementation(vi.fn());
    const store = createApiBudgetHoldStore({
      backend: createRedisHoldBackend({
        eval: vi.fn().mockRejectedValue(new Error("redis down")),
        zrem: vi.fn(),
      }),
    });

    const result = await store.reserve(baseInput);

    expect(result).toEqual({ kind: "unavailable" });
    expect(logError).toHaveBeenCalledWith(
      "[api-budget] hold store unavailable",
      expect.objectContaining({ userId: USER_ID, apiKeyId: KEY_ID })
    );
    logError.mockRestore();
  });

  it("reports unavailable for an unexpected script reply, never a hold", async () => {
    const logError = vi.spyOn(console, "error").mockImplementation(vi.fn());
    const store = createApiBudgetHoldStore({
      backend: createRedisHoldBackend({
        eval: vi.fn().mockResolvedValue("garbage"),
        zrem: vi.fn(),
      }),
    });

    const result = await store.reserve(baseInput);

    expect(result).toEqual({ kind: "unavailable" });
    expect(logError).toHaveBeenCalled();
    logError.mockRestore();
  });

  it("logs a failed release instead of rejecting", async () => {
    const logError = vi.spyOn(console, "error").mockImplementation(vi.fn());
    const store = createApiBudgetHoldStore({
      backend: createRedisHoldBackend({
        eval: vi.fn().mockResolvedValue([0, 700]),
        zrem: vi.fn().mockRejectedValue(new Error("redis down")),
      }),
    });
    const result = await store.reserve(baseInput);

    const release = result.kind === "held" ? result.release() : undefined;

    await expect(release).resolves.toBeUndefined();
    expect(logError).toHaveBeenCalledWith(
      "[api-budget] release failed",
      expect.objectContaining({ userId: USER_ID })
    );
    logError.mockRestore();
  });
});
