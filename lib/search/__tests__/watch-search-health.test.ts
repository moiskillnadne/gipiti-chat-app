import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  env: { isProductionDeployment: true },
  scheduleOpsAlert: vi.fn(),
  sendOpsAlert: vi.fn(),
  waitUntil: vi.fn(),
}));

vi.mock("@vercel/functions", () => ({ waitUntil: mocks.waitUntil }));
vi.mock("@/server/env", () => mocks.env);
vi.mock("@/server/integrations/redis/client", () => ({
  getUpstashClient: () => null,
}));
vi.mock("@/server/modules/alerts/send-ops-alert", () => ({
  scheduleOpsAlert: mocks.scheduleOpsAlert,
  sendOpsAlert: mocks.sendOpsAlert,
}));

/** The counters live in module state: a fresh module per test. */
const load = async () => {
  vi.resetModules();
  const [watcher, gateway, lookups] = await Promise.all([
    import("@/lib/search/watch-search-health"),
    // The classifier tells errors by class: take those of the fresh modules.
    import("@ai-sdk/gateway"),
    import("@/server/integrations/web-search/lookup-error"),
  ]);
  const toError = (status: number) =>
    new gateway.GatewayInternalServerError({
      message: "failed",
      statusCode: status,
    });
  return {
    ...watcher,
    failWith: (status: number, userId = "user-1") =>
      watcher.watchSearchFailure({ error: toError(status), userId }),
    failTool: (isPageRead: boolean, userId = "user-1") =>
      watcher.watchSearchFailure({
        error: new lookups.LookupError("tool_error"),
        userId,
        isPageRead,
      }),
  };
};

/** Waits for the counting that was handed to the platform. */
const settle = () =>
  Promise.all(mocks.waitUntil.mock.calls.map(([counting]) => counting));

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ now: 0 });
  mocks.env.isProductionDeployment = true;
  vi.spyOn(console, "warn").mockImplementation(() => null);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("a refused account", () => {
  it.each([
    [402, "из-за баланса", "Пополните баланс AI Gateway в Vercel"],
    [401, "не принимает наш доступ", "Проверьте доступ к AI Gateway"],
    [403, "не принимает наш доступ", "Проверьте доступ к AI Gateway"],
  ])("alerts at the first %i", async (status, title, advice) => {
    const { failWith } = await load();

    failWith(status);

    expect(mocks.scheduleOpsAlert).toHaveBeenCalledExactlyOnceWith({
      key: "search-account-refused",
      title: expect.stringContaining(title),
      message: expect.stringContaining(advice),
      details: { code: status },
      dedupeId: String(status),
      dedupeSeconds: 21_600,
    });
  });
});

describe("an unavailable search", () => {
  it("alerts at the fifth user's failure, not before", async () => {
    const { failWith } = await load();

    for (let index = 0; index < 4; index++) {
      failWith(503, `user-${index}`);
    }
    await settle();
    expect(mocks.sendOpsAlert).not.toHaveBeenCalled();

    failWith(429, "user-4");
    await settle();

    expect(mocks.sendOpsAlert).toHaveBeenCalledExactlyOnceWith({
      key: "search-unavailable",
      title: expect.any(String),
      message: expect.stringContaining("Web search error"),
      details: { count: 5, windowMinutes: 30, lastCode: 429 },
      dedupeSeconds: 21_600,
    });
  });

  it("does not alert at one 400", async () => {
    const { failWith } = await load();

    failWith(400);
    await settle();

    expect(mocks.scheduleOpsAlert).not.toHaveBeenCalled();
    expect(mocks.sendOpsAlert).not.toHaveBeenCalled();
  });

  it("counts one user's failures within a minute once", async () => {
    const { failWith } = await load();

    for (let index = 0; index < 10; index++) {
      failWith(500);
    }
    await settle();

    expect(mocks.sendOpsAlert).not.toHaveBeenCalled();
  });

  it("alerts for one user who fails in five minutes", async () => {
    const { failWith } = await load();

    for (let minute = 0; minute < 5; minute++) {
      failWith(500);
      await settle();
      vi.advanceTimersByTime(60_000);
    }

    expect(mocks.sendOpsAlert).toHaveBeenCalledOnce();
  });

  it("counts nothing outside production", async () => {
    mocks.env.isProductionDeployment = false;
    const { failWith } = await load();

    failWith(500);

    expect(mocks.waitUntil).not.toHaveBeenCalled();
  });
});

describe("watchSearchFailure", () => {
  it("counts a tool error of a search", async () => {
    const { failTool } = await load();

    failTool(false);

    expect(mocks.waitUntil).toHaveBeenCalledOnce();
  });

  it("never reports an ignored failure", async () => {
    const { failWith, failTool, watchSearchFailure } = await load();

    for (let index = 0; index < 10; index++) {
      failWith(422, `user-${index}`);
      failTool(true, `user-${index}`);
      watchSearchFailure({
        error: new Error("Search query must be at least 3 characters"),
        userId: `user-${index}`,
      });
    }

    expect(mocks.waitUntil).not.toHaveBeenCalled();
    expect(mocks.scheduleOpsAlert).not.toHaveBeenCalled();
  });

  it("puts nothing personal into an alert", async () => {
    const { failWith } = await load();

    failWith(402, "person@example.com");
    for (let index = 0; index < 5; index++) {
      failWith(500, `person-${index}@example.com`);
    }
    await settle();

    const alerts = [
      ...mocks.scheduleOpsAlert.mock.calls,
      ...mocks.sendOpsAlert.mock.calls,
    ];
    expect(alerts).toHaveLength(2);
    expect(JSON.stringify(alerts)).not.toContain("person");
  });

  it("throws nothing when the platform or the alert fails", async () => {
    mocks.scheduleOpsAlert.mockImplementation(() => {
      throw new Error("alert");
    });
    mocks.waitUntil.mockImplementation(() => {
      throw new Error("no request scope");
    });
    const { failWith } = await load();

    expect(() => {
      failWith(401);
      failWith(500);
    }).not.toThrow();
    expect(console.warn).toHaveBeenCalledTimes(2);
  });
});
