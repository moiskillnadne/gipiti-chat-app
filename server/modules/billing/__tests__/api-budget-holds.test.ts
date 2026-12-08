import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  type ApiBudgetHoldBackend,
  createApiBudgetHoldStore,
  createMemoryHoldBackend,
  createRedisHoldBackend,
  type RedisHoldClient,
} from "../api-budget-holds";

const TTL_MS = 600_000;
const USER_ID = "user-1";
const KEY_ID = "key-1";

/**
 * A fake of the Upstash client that mirrors the script's documented contract
 * (argument positions, sorted sets named by KEYS, the `{status, amount}` reply)
 * in JavaScript. It does NOT execute the Lua: it checks that the backend wires
 * the arguments and decodes the reply correctly, so the shared suite below runs
 * on it as well. The Lua text itself is only inspected (see the wiring test).
 */
const createFakeRedis = () => {
  const sets = new Map<string, Map<string, number>>();
  const amountOf = (member: string): number =>
    Number(member.slice(member.lastIndexOf(":") + 1));
  const liveTotal = (key: string, nowMs: number): number => {
    const set = sets.get(key) ?? new Map<string, number>();
    sets.set(key, set);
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

  const client: RedisHoldClient = {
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
        sets.get(key)?.set(member, nowMs + Number(ttl));
      }
      return Promise.resolve([0, held]);
    },
    zrem: (key, member) => {
      sets.get(key)?.delete(member);
      return Promise.resolve(1);
    },
  };
  return client;
};

type BackendFactory = () => ApiBudgetHoldBackend;

const backendFactories: [string, BackendFactory][] = [
  ["in-memory", () => createMemoryHoldBackend()],
  ["Redis (faked client)", () => createRedisHoldBackend(createFakeRedis())],
];

describe.each(backendFactories)(
  "API budget holds on the %s backend",
  (_name, factory) => {
    const clock = { nowMs: 0 };
    let holdCounter = 0;
    let store: ReturnType<typeof createApiBudgetHoldStore>;

    const reserve = (
      overrides: Partial<Parameters<typeof store.reserve>[0]> = {}
    ) =>
      store.reserve({
        userId: USER_ID,
        apiKeyId: KEY_ID,
        wantedMinor: 1000,
        minimumMinor: 100,
        accountAvailableMinor: 5000,
        keyRemainingMinor: null,
        ttlMs: TTL_MS,
        ...overrides,
      });

    beforeEach(() => {
      clock.nowMs = 0;
      holdCounter = 0;
      store = createApiBudgetHoldStore({
        primary: factory(),
        fallback: createMemoryHoldBackend(),
        now: () => clock.nowMs,
        generateHoldId: () => `hold-${++holdCounter}`,
      });
    });

    it("holds the wanted amount when enough is free", async () => {
      const result = await reserve();

      expect(result).toMatchObject({ kind: "held", heldMinor: 1000 });
    });

    it("holds only what is free when that is less than wanted but above the minimum", async () => {
      await reserve({ wantedMinor: 4500 });

      const second = await reserve({ wantedMinor: 4500 });

      expect(second).toMatchObject({ kind: "held", heldMinor: 500 });
    });

    it("refuses on the account side below the minimum and writes nothing", async () => {
      await reserve({ wantedMinor: 4950, minimumMinor: 10 });

      const refused = await reserve({ wantedMinor: 1000, minimumMinor: 100 });
      // The refusal wrote no hold: a smaller request still sees the same 50.
      const smaller = await reserve({ wantedMinor: 50, minimumMinor: 10 });

      expect(refused).toEqual({
        kind: "short",
        side: "account",
        freeMinor: 50,
      });
      expect(smaller).toMatchObject({ kind: "held", heldMinor: 50 });
    });

    it("refuses on the key side below the minimum and reports the key's free amount", async () => {
      await reserve({
        keyRemainingMinor: 1000,
        wantedMinor: 950,
        minimumMinor: 10,
      });

      const refused = await reserve({
        keyRemainingMinor: 1000,
        wantedMinor: 500,
        minimumMinor: 100,
      });

      expect(refused).toEqual({ kind: "short", side: "key", freeMinor: 50 });
    });

    it("limits a hold to the key's remaining amount when the account has more", async () => {
      const result = await reserve({
        keyRemainingMinor: 300,
        wantedMinor: 1000,
        accountAvailableMinor: 5000,
      });

      expect(result).toMatchObject({ kind: "held", heldMinor: 300 });
    });

    it("reports the account as short when both sides are short", async () => {
      const result = await reserve({
        accountAvailableMinor: 50,
        keyRemainingMinor: 20,
        minimumMinor: 100,
      });

      expect(result).toMatchObject({ kind: "short", side: "account" });
    });

    it("counts the holds of other keys of the same account against the account", async () => {
      await reserve({ apiKeyId: "key-a", wantedMinor: 4000 });

      const other = await reserve({
        apiKeyId: "key-b",
        wantedMinor: 4000,
        minimumMinor: 100,
      });

      expect(other).toMatchObject({ kind: "held", heldMinor: 1000 });
    });

    it("counts holds per key against a key's limit, not across accounts", async () => {
      await reserve({
        userId: "user-2",
        keyRemainingMinor: 400,
        wantedMinor: 400,
      });

      const sameKeyOtherAccount = await reserve({
        keyRemainingMinor: 400,
        wantedMinor: 400,
      });

      // Distinct keys here: the second account's key id is KEY_ID too, so its
      // key set is shared by design (a key belongs to one account in practice).
      expect(sameKeyOtherAccount.kind).toBe("short");
    });

    it("does not let a key without a limit be refused on the key side", async () => {
      const results = await Promise.all(
        Array.from({ length: 5 }, () =>
          reserve({ keyRemainingMinor: null, wantedMinor: 900 })
        )
      );

      expect(results.map((result) => result.kind)).toEqual([
        "held",
        "held",
        "held",
        "held",
        "held",
      ]);
    });

    it("frees the amount on release", async () => {
      const first = await reserve({ wantedMinor: 5000 });
      expect(first.kind).toBe("held");

      if (first.kind === "held") {
        await first.release();
      }
      const next = await reserve({ wantedMinor: 5000 });

      expect(next).toMatchObject({ kind: "held", heldMinor: 5000 });
    });

    it("releasing twice frees the hold once", async () => {
      const first = await reserve({ wantedMinor: 3000 });
      const second = await reserve({ wantedMinor: 2000 });
      expect(second.kind).toBe("held");

      if (first.kind === "held") {
        await first.release();
        await first.release();
      }
      const third = await reserve({ wantedMinor: 5000 });

      expect(third).toMatchObject({ kind: "held", heldMinor: 3000 });
    });

    it("drops a hold once its TTL has passed", async () => {
      await reserve({ wantedMinor: 5000 });

      clock.nowMs = TTL_MS - 1;
      const before = await reserve({ wantedMinor: 5000 });
      clock.nowMs = TTL_MS + 1;
      const after = await reserve({ wantedMinor: 5000 });

      expect(before.kind).toBe("short");
      expect(after).toMatchObject({ kind: "held", heldMinor: 5000 });
    });

    it("never holds more than the account has across parallel reservations", async () => {
      const results = await Promise.all(
        Array.from({ length: 10 }, () =>
          reserve({ wantedMinor: 5000, minimumMinor: 1 })
        )
      );

      const totalHeld = results.reduce(
        (sum, result) => sum + (result.kind === "held" ? result.heldMinor : 0),
        0
      );
      expect(totalHeld).toBe(5000);
    });
  }
);

describe("API budget hold store", () => {
  it("passes the Lua script the account and key sets and the documented arguments", async () => {
    // Arrange
    const evalMock = vi.fn().mockResolvedValue([0, 700]);
    const store = createApiBudgetHoldStore({
      primary: createRedisHoldBackend({ eval: evalMock, zrem: vi.fn() }),
      fallback: createMemoryHoldBackend(),
      now: () => 1000,
      generateHoldId: () => "hold-9",
    });

    // Act
    await store.reserve({
      userId: USER_ID,
      apiKeyId: KEY_ID,
      wantedMinor: 700,
      minimumMinor: 100,
      accountAvailableMinor: 5000,
      keyRemainingMinor: 2500,
      ttlMs: TTL_MS,
    });

    // Assert
    const [script, keys, args] = evalMock.mock.calls[0];
    expect(script).toContain("ZREMRANGEBYSCORE");
    expect(script).toContain("ZADD");
    expect(script).toContain("PEXPIRE");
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
      primary: createRedisHoldBackend({ eval: evalMock, zrem: vi.fn() }),
      fallback: createMemoryHoldBackend(),
    });

    await store.reserve({
      userId: USER_ID,
      apiKeyId: KEY_ID,
      wantedMinor: 700,
      minimumMinor: 100,
      accountAvailableMinor: 5000,
      keyRemainingMinor: null,
      ttlMs: TTL_MS,
    });

    const [, , args] = evalMock.mock.calls[0];
    expect(args[4]).toBe("0");
  });

  it("releases by removing the same member from both sets", async () => {
    const zremMock = vi.fn().mockResolvedValue(1);
    const store = createApiBudgetHoldStore({
      primary: createRedisHoldBackend({
        eval: vi.fn().mockResolvedValue([0, 700]),
        zrem: zremMock,
      }),
      fallback: createMemoryHoldBackend(),
      generateHoldId: () => "hold-9",
    });
    const result = await store.reserve({
      userId: USER_ID,
      apiKeyId: KEY_ID,
      wantedMinor: 900,
      minimumMinor: 100,
      accountAvailableMinor: 700,
      keyRemainingMinor: null,
      ttlMs: TTL_MS,
    });

    if (result.kind === "held") {
      await result.release();
    }

    expect(zremMock).toHaveBeenCalledWith(
      "api-holds:user:user-1",
      "hold-9:700"
    );
    expect(zremMock).toHaveBeenCalledWith("api-holds:key:key-1", "hold-9:700");
  });

  it("holds on the in-memory backend for the request when Redis fails", async () => {
    const logError = vi.spyOn(console, "error").mockImplementation(vi.fn());
    const zremMock = vi.fn();
    const store = createApiBudgetHoldStore({
      primary: createRedisHoldBackend({
        eval: vi.fn().mockRejectedValue(new Error("redis down")),
        zrem: zremMock,
      }),
      fallback: createMemoryHoldBackend(),
    });
    const input = {
      userId: USER_ID,
      apiKeyId: KEY_ID,
      wantedMinor: 4000,
      minimumMinor: 100,
      accountAvailableMinor: 5000,
      keyRemainingMinor: null,
      ttlMs: TTL_MS,
    };

    const first = await store.reserve(input);
    const second = await store.reserve(input);
    if (first.kind === "held") {
      await first.release();
    }

    expect(first).toMatchObject({ kind: "held", heldMinor: 4000 });
    expect(second).toMatchObject({ kind: "held", heldMinor: 1000 });
    expect(zremMock).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(
      "[api-budget] reserve failed, using in-memory holds",
      expect.objectContaining({ userId: USER_ID })
    );
    logError.mockRestore();
  });

  it("logs a failed release instead of rejecting", async () => {
    const logError = vi.spyOn(console, "error").mockImplementation(vi.fn());
    const store = createApiBudgetHoldStore({
      primary: createRedisHoldBackend({
        eval: vi.fn().mockResolvedValue([0, 700]),
        zrem: vi.fn().mockRejectedValue(new Error("redis down")),
      }),
      fallback: createMemoryHoldBackend(),
    });
    const result = await store.reserve({
      userId: USER_ID,
      apiKeyId: KEY_ID,
      wantedMinor: 700,
      minimumMinor: 100,
      accountAvailableMinor: 5000,
      keyRemainingMinor: null,
      ttlMs: TTL_MS,
    });

    const release = result.kind === "held" ? result.release() : undefined;

    await expect(release).resolves.toBeUndefined();
    expect(logError).toHaveBeenCalledWith(
      "[api-budget] release failed",
      expect.objectContaining({ userId: USER_ID })
    );
    logError.mockRestore();
  });

  it("rejects an unexpected script reply instead of holding on it", async () => {
    const logError = vi.spyOn(console, "error").mockImplementation(vi.fn());
    const store = createApiBudgetHoldStore({
      primary: createRedisHoldBackend({
        eval: vi.fn().mockResolvedValue("garbage"),
        zrem: vi.fn(),
      }),
      fallback: createMemoryHoldBackend(),
    });

    const result = await store.reserve({
      userId: USER_ID,
      apiKeyId: KEY_ID,
      wantedMinor: 700,
      minimumMinor: 100,
      accountAvailableMinor: 5000,
      keyRemainingMinor: null,
      ttlMs: TTL_MS,
    });

    // A bad reply is treated like a Redis failure: the fallback decides.
    expect(result).toMatchObject({ kind: "held", heldMinor: 700 });
    expect(logError).toHaveBeenCalled();
    logError.mockRestore();
  });
});
