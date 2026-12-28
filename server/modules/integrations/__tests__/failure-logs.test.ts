import { MCPClientError } from "@ai-sdk/mcp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { IntegrationConnection } from "@/server/db/schema";
import type { ConnectionRun } from "@/server/modules/integrations/failure-log";
import { runOnConnection } from "@/server/modules/integrations/run-on-connection";

const mocks = vi.hoisted(() => ({
  getConnectionOfUser: vi.fn(),
  markNeedsReauth: vi.fn(),
  takeRefreshLease: vi.fn(),
  refreshToken: { current: "secret-refresh" as string | undefined },
  watchServiceFailure: vi.fn(),
  watchLostAccess: vi.fn(),
}));

vi.mock("@/server/modules/integrations/queries/connections", () => ({
  commitRefreshedTokens: vi.fn(() => Promise.resolve(true)),
  getConnectionOfUser: mocks.getConnectionOfUser,
  markNeedsReauth: mocks.markNeedsReauth,
  releaseRefreshLease: vi.fn(),
  takeRefreshLease: mocks.takeRefreshLease,
}));
vi.mock("@/server/modules/integrations/credentials", () => ({
  openCredentials: () => ({
    accessToken: "secret-access",
    refreshToken: mocks.refreshToken.current,
    client: { clientId: "id" },
    tokenEndpoint: "https://auth.example.test/token",
  }),
  sealCredentials: vi.fn(),
}));
vi.mock("@/server/modules/integrations/watch-service-health", () => ({
  watchServiceFailure: mocks.watchServiceFailure,
  watchLostAccess: mocks.watchLostAccess,
}));

const CALL: ConnectionRun = { operation: "call", toolName: "search" };

const connectionOf = (
  overrides: Partial<IntegrationConnection> = {}
): IntegrationConnection =>
  ({
    id: "connection-1",
    userId: "user-1",
    provider: "linear",
    status: "active",
    accessTokenExpiresAt: null,
    tokenVersion: 3,
    tools: [{ name: "search" }],
    ...overrides,
  }) as IntegrationConnection;

const expired = { accessTokenExpiresAt: new Date(0) };

const httpError = (statusCode: number): MCPClientError =>
  new MCPClientError({ message: "secret words of the service", statusCode });

const failWith = (thrown: unknown) => () => Promise.reject(thrown);

const fetchMock = vi.fn<typeof fetch>();
let warn = vi.spyOn(console, "warn");
let error = vi.spyOn(console, "error");

const answerToken = (status: number, oauthError: string): void => {
  fetchMock.mockImplementation(() =>
    Promise.resolve(
      Response.json(
        { error: oauthError, error_description: "secret description" },
        { status }
      )
    )
  );
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.refreshToken.current = "secret-refresh";
  mocks.markNeedsReauth.mockResolvedValue(true);
  mocks.takeRefreshLease.mockResolvedValue(true);
  warn = vi.spyOn(console, "warn").mockImplementation(() => null);
  error = vi.spyOn(console, "error").mockImplementation(() => null);
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const callFailed = (fields: Record<string, unknown>) => [
  "[integrations] call failed",
  {
    provider: "linear",
    connectionId: "connection-1",
    operation: "call",
    toolName: "search",
    ...fields,
  },
];

describe("call failed", () => {
  it("says what was run and nothing the service said", async () => {
    await expect(
      runOnConnection(connectionOf(), CALL, undefined, failWith(httpError(500)))
    ).rejects.toMatchObject({ code: "unavailable" });

    expect(warn.mock.calls).toStrictEqual([
      callFailed({
        code: "unavailable",
        rpcCode: undefined,
        statusCode: 500,
        errorName: "MCPClientError",
      }),
    ]);
    expect(mocks.watchServiceFailure).toHaveBeenCalledExactlyOnceWith(
      "linear",
      "connection-1",
      "unavailable"
    );
  });

  it.each([
    ["a list", { operation: "list" } as const, "tools/list"],
    [
      "a tool not in the stored list",
      { operation: "call", toolName: "secret-name" } as const,
      undefined,
    ],
  ])("names the tool of %s", async (_case, run, toolName) => {
    await expect(
      runOnConnection(connectionOf(), run, undefined, failWith(httpError(500)))
    ).rejects.toThrow();

    expect(warn.mock.calls[0]?.[1]).toMatchObject({ toolName });
  });

  it("is silent, and nothing is counted, when the user pressed stop", async () => {
    const abort = new AbortController();
    abort.abort();

    await expect(
      runOnConnection(
        connectionOf(),
        CALL,
        abort.signal,
        failWith(httpError(500))
      )
    ).rejects.toThrow();

    expect(warn).not.toHaveBeenCalled();
    expect(mocks.watchServiceFailure).not.toHaveBeenCalled();
  });

  it.each([
    [500, "unavailable"],
    [403, "no_permission"],
  ])("does not count a read for card labels (%s)", async (status) => {
    await expect(
      runOnConnection(
        connectionOf(),
        { operation: "labels", toolName: "search" },
        undefined,
        failWith(httpError(status))
      )
    ).rejects.toThrow();

    expect(warn).toHaveBeenCalledOnce();
    expect(mocks.watchServiceFailure).not.toHaveBeenCalled();
    expect(mocks.watchLostAccess).not.toHaveBeenCalled();
  });

  it("counts a 403 as a user without access", async () => {
    await expect(
      runOnConnection(connectionOf(), CALL, undefined, failWith(httpError(403)))
    ).rejects.toThrow();

    expect(mocks.watchLostAccess).toHaveBeenCalledExactlyOnceWith(
      "linear",
      "connection-1",
      "no_permission"
    );
    expect(mocks.watchServiceFailure).not.toHaveBeenCalled();
  });

  it.each([400, 429])("counts a %s toward neither alert", async (status) => {
    await expect(
      runOnConnection(
        connectionOf(),
        CALL,
        undefined,
        failWith(httpError(status))
      )
    ).rejects.toThrow();

    expect(mocks.watchLostAccess).not.toHaveBeenCalled();
    expect(mocks.watchServiceFailure).not.toHaveBeenCalled();
  });
});

describe("a token that is not renewed", () => {
  it.each([
    ["linear", 503, "temporarily_unavailable", "warn"],
    ["gmail", 401, "invalid_client", "error"],
  ] as const)(
    "of %s is logged once beside the failed call",
    async (provider, status, oauthError, level) => {
      answerToken(status, oauthError);

      await expect(
        runOnConnection(
          connectionOf({ provider, ...expired }),
          CALL,
          undefined,
          vi.fn()
        )
      ).rejects.toMatchObject({ code: "unavailable" });

      const line = [
        "[integrations] token not renewed",
        {
          provider,
          connectionId: "connection-1",
          code: "server_unavailable",
          status,
          oauthError,
        },
      ];
      const logged = level === "error" ? error.mock.calls : warn.mock.calls;
      expect(logged[0]).toStrictEqual(line);
      expect(error.mock.calls).toHaveLength(level === "error" ? 1 : 0);
      expect(warn.mock.calls.at(-1)).toStrictEqual([
        "[integrations] call failed",
        {
          provider,
          connectionId: "connection-1",
          operation: "call",
          toolName: "search",
          code: "unavailable",
          rpcCode: undefined,
          statusCode: undefined,
          errorName: "IntegrationError",
        },
      ]);
      expect(mocks.watchServiceFailure).toHaveBeenCalledExactlyOnceWith(
        provider,
        "connection-1",
        "unavailable"
      );
    }
  );
});

describe("access ended", () => {
  const ended = (fields: Record<string, unknown>) => [
    "[integrations] access ended",
    { provider: "linear", connectionId: "connection-1", ...fields },
  ];

  it.each([
    [400, "invalid_grant", "grant_rejected"],
    [401, "invalid_client", "client_refused"],
  ])(
    "is the only line for a refresh answered %s %s",
    async (status, oauthError, cause) => {
      answerToken(status, oauthError);

      await expect(
        runOnConnection(connectionOf(expired), CALL, undefined, vi.fn())
      ).rejects.toMatchObject({ code: "needs_reauth" });

      expect(warn.mock.calls).toStrictEqual([
        ended({ cause, oauthError, status }),
      ]);
      expect(error).not.toHaveBeenCalled();
      expect(mocks.watchLostAccess).toHaveBeenCalledExactlyOnceWith(
        "linear",
        "connection-1",
        "needs_reauth"
      );
    }
  );

  it("names a token that cannot be renewed", async () => {
    mocks.refreshToken.current = undefined;

    await expect(
      runOnConnection(connectionOf(), CALL, undefined, failWith(httpError(401)))
    ).rejects.toMatchObject({ code: "needs_reauth" });

    expect(warn.mock.calls).toStrictEqual([
      ended({
        cause: "no_refresh_token",
        oauthError: undefined,
        status: undefined,
      }),
    ]);
  });

  it("names a fresh token that is refused too", async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(Response.json({ access_token: "secret-new" }))
    );

    await expect(
      runOnConnection(connectionOf(), CALL, undefined, failWith(httpError(401)))
    ).rejects.toMatchObject({ code: "needs_reauth" });

    expect(warn.mock.calls).toStrictEqual([
      ended({
        cause: "refused_after_refresh",
        oauthError: undefined,
        status: undefined,
      }),
    ]);
    expect(mocks.markNeedsReauth).toHaveBeenCalledWith("connection-1", 4);
  });

  it("is not said again when another request ended it", async () => {
    mocks.refreshToken.current = undefined;
    mocks.markNeedsReauth.mockResolvedValue(false);

    await expect(
      runOnConnection(connectionOf(), CALL, undefined, failWith(httpError(401)))
    ).rejects.toThrow();

    expect(warn.mock.calls.map(([line]) => line)).toEqual([
      "[integrations] call failed",
    ]);
    expect(mocks.watchLostAccess).not.toHaveBeenCalled();
  });

  it("is not said by a request that only waited for another refresh", async () => {
    vi.useFakeTimers();
    mocks.takeRefreshLease.mockResolvedValue(false);
    mocks.getConnectionOfUser.mockResolvedValue(
      connectionOf({ status: "needs_reauth" })
    );

    const failed = expect(
      runOnConnection(connectionOf(expired), CALL, undefined, vi.fn())
    ).rejects.toMatchObject({ code: "needs_reauth" });
    await vi.advanceTimersByTimeAsync(1000);
    await failed;

    expect(warn.mock.calls.map(([line]) => line)).toEqual([
      "[integrations] call failed",
    ]);
    expect(mocks.watchLostAccess).not.toHaveBeenCalled();
  });
});
