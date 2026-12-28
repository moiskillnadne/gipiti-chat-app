import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  env: { isProductionDeployment: true },
  redis: { current: null as unknown },
  sendOpsAlert: vi.fn(),
  waitUntil: vi.fn(),
}));

vi.mock("@vercel/functions", () => ({ waitUntil: mocks.waitUntil }));
vi.mock("@/server/env", () => mocks.env);
vi.mock("@/server/integrations/redis/client", () => ({
  getUpstashClient: () => mocks.redis.current,
}));
vi.mock("@/server/modules/alerts/send-ops-alert", () => ({
  sendOpsAlert: mocks.sendOpsAlert,
}));

/** The counters live in module state: a fresh module per test. */
const load = async () => {
  vi.resetModules();
  return await import("@/server/modules/integrations/watch-service-health");
};

const createFakeRedis = () => {
  const sets = new Map<string, Set<string>>();
  return {
    sets,
    sadd: vi.fn((key: string, member: string) => {
      const set = sets.get(key) ?? new Set<string>();
      const added = set.has(member) ? 0 : 1;
      sets.set(key, set.add(member));
      return Promise.resolve(added);
    }),
    expire: vi.fn(() => Promise.resolve(1)),
    scard: vi.fn((key: string) => Promise.resolve(sets.get(key)?.size ?? 0)),
  };
};

/** Waits for the counting that was handed to the platform. */
const settle = () =>
  Promise.all(mocks.waitUntil.mock.calls.map(([counting]) => counting));

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ now: 0 });
  mocks.env.isProductionDeployment = true;
  mocks.redis.current = createFakeRedis();
  vi.spyOn(console, "warn").mockImplementation(() => null);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe.each([
  ["with Redis", () => createFakeRedis()],
  ["without Redis", () => null],
  ["with Redis down", () => ({ sadd: () => Promise.reject(new Error("x")) })],
])("counting %s", (_case, buildRedis) => {
  beforeEach(() => {
    mocks.redis.current = buildRedis();
  });

  it("alerts at the fifth failure of one service, not before", async () => {
    const { watchServiceFailure } = await load();

    for (let index = 0; index < 4; index++) {
      watchServiceFailure("linear", `connection-${index}`, "timeout");
    }
    watchServiceFailure("gmail", "connection-9", "timeout");
    await settle();
    expect(mocks.sendOpsAlert).not.toHaveBeenCalled();

    watchServiceFailure("linear", "connection-4", "unavailable");
    await settle();

    expect(mocks.sendOpsAlert).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        key: "integration-service-unavailable",
        dedupeId: "linear",
        dedupeSeconds: 21_600,
        details: {
          provider: "linear",
          count: 5,
          windowMinutes: 30,
          lastCode: "unavailable",
        },
      })
    );
  });

  it("alerts at the third connection that lost access, not before", async () => {
    const { watchLostAccess } = await load();

    watchLostAccess("linear", "connection-1", "needs_reauth");
    watchLostAccess("linear", "connection-2", "rejected");
    await settle();
    expect(mocks.sendOpsAlert).not.toHaveBeenCalled();

    watchLostAccess("linear", "connection-3", "no_permission");
    await settle();

    expect(mocks.sendOpsAlert).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        key: "integration-access-lost",
        dedupeId: "linear",
        details: {
          provider: "linear",
          count: 3,
          windowMinutes: 60,
          lastCode: "no_permission",
        },
      })
    );
  });

  it("counts a burst of one connection within a minute once", async () => {
    const { watchServiceFailure } = await load();

    for (let index = 0; index < 10; index++) {
      watchServiceFailure("linear", "connection-1", "timeout");
    }
    await settle();

    expect(mocks.sendOpsAlert).not.toHaveBeenCalled();
  });

  it("alerts for one connection that fails in five minutes", async () => {
    const { watchServiceFailure } = await load();

    for (let minute = 0; minute < 5; minute++) {
      expect(mocks.sendOpsAlert).not.toHaveBeenCalled();
      watchServiceFailure("linear", "connection-1", "timeout");
      await settle();
      vi.advanceTimersByTime(60_000);
    }

    expect(mocks.sendOpsAlert).toHaveBeenCalledOnce();
  });

  it("alerts for two connections over three minutes, at the fifth", async () => {
    const { watchServiceFailure } = await load();

    for (let minute = 0; minute < 3; minute++) {
      watchServiceFailure("linear", "connection-1", "timeout");
      await settle();
      watchServiceFailure("linear", "connection-2", "timeout");
      await settle();
      vi.advanceTimersByTime(60_000);
    }

    expect(
      mocks.sendOpsAlert.mock.calls.map(([alert]) => alert.details.count)
    ).toEqual([5, 6]);
  });

  it("says nothing more for a member already counted", async () => {
    const { watchLostAccess } = await load();

    for (const id of ["1", "2", "3", "3", "1"]) {
      watchLostAccess("linear", id, "needs_reauth");
      await settle();
    }

    expect(mocks.sendOpsAlert).toHaveBeenCalledOnce();
  });

  it("never alerts for one connection, however often it loses access", async () => {
    const { watchLostAccess } = await load();

    for (let index = 0; index < 10; index++) {
      watchLostAccess("linear", "connection-1", "rejected");
    }
    await settle();

    expect(mocks.sendOpsAlert).not.toHaveBeenCalled();
  });
});

describe("counting", () => {
  it("sets the expiry every time, only when there is none", async () => {
    const redis = createFakeRedis();
    mocks.redis.current = redis;
    const { watchLostAccess } = await load();

    watchLostAccess("linear", "connection-1", "rejected");
    watchLostAccess("linear", "connection-2", "rejected");
    await settle();

    const key = "integration-health:integration-access-lost:linear";
    expect(redis.expire.mock.calls).toEqual([
      [key, 3600, "NX"],
      [key, 3600, "NX"],
    ]);
  });

  it("starts anew after the window", async () => {
    mocks.redis.current = null;
    const { watchServiceFailure } = await load();

    for (let index = 0; index < 4; index++) {
      watchServiceFailure("linear", `connection-${index}`, "timeout");
    }
    await settle();
    vi.advanceTimersByTime(30 * 60 * 1000);
    watchServiceFailure("linear", "connection-4", "timeout");
    await settle();

    expect(mocks.sendOpsAlert).not.toHaveBeenCalled();
  });

  it("does not make the caller wait for a slow Redis", async () => {
    mocks.redis.current = {
      sadd: () =>
        new Promise(() => {
          // Never settles.
        }),
    };
    const { watchServiceFailure } = await load();

    expect(
      watchServiceFailure("linear", "connection-1", "timeout")
    ).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1500);

    await expect(settle()).resolves.toBeDefined();
    expect(console.warn).toHaveBeenCalledWith(
      "[integrations] Redis unavailable, counting in memory",
      { errorName: "Error" }
    );
  });

  it("does nothing outside production", async () => {
    mocks.env.isProductionDeployment = false;
    const { watchServiceFailure } = await load();

    watchServiceFailure("linear", "connection-1", "timeout");

    expect(mocks.waitUntil).not.toHaveBeenCalled();
  });

  it("throws nothing when the platform or the alert fails", async () => {
    mocks.waitUntil.mockImplementation(() => {
      throw new Error("no request scope");
    });
    mocks.sendOpsAlert.mockRejectedValue(new Error("alert"));
    const { watchServiceFailure } = await load();

    expect(() => {
      for (let index = 0; index < 5; index++) {
        watchServiceFailure("linear", `connection-${index}`, "timeout");
      }
    }).not.toThrow();
    await expect(settle()).resolves.toBeDefined();
  });
});
