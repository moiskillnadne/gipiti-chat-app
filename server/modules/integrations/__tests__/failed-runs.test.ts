import { MCPClientError } from "@ai-sdk/mcp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { IntegrationConnection } from "@/server/db/schema";
import { decideIntegrationAction } from "@/server/modules/integrations/decide-action";
import { runOnConnection } from "@/server/modules/integrations/run-on-connection";

// The real run on a connection, with the real counting, over a fake Redis.

const mocks = vi.hoisted(() => ({
  sets: new Map<string, Set<string>>(),
  callMcpTool: vi.fn(),
  takeRefreshLease: vi.fn(),
  getConnectionOfUser: vi.fn(),
  getActionOfUser: vi.fn(),
  decideAction: vi.fn(),
  waitUntil: vi.fn(),
}));

vi.mock("@vercel/functions", () => ({ waitUntil: mocks.waitUntil }));
vi.mock("@/server/env", () => ({ isProductionDeployment: true }));
vi.mock("@/server/integrations/redis/client", () => ({
  getUpstashClient: () => ({
    sadd: (key: string, member: string) => {
      const set = mocks.sets.get(key) ?? new Set<string>();
      const added = set.has(member) ? 0 : 1;
      mocks.sets.set(key, set.add(member));
      return Promise.resolve(added);
    },
    expire: () => Promise.resolve(1),
    scard: (key: string) => Promise.resolve(mocks.sets.get(key)?.size ?? 0),
  }),
}));
vi.mock("@/server/modules/alerts/send-ops-alert", () => ({
  sendOpsAlert: vi.fn(),
}));
vi.mock("@/server/modules/integrations/mcp-client", () => ({
  callMcpTool: mocks.callMcpTool,
  callMcpToolAsUser: vi.fn(),
}));
vi.mock("@/server/modules/integrations/queries/actions", () => ({
  askUser: vi.fn(),
  decideAction: mocks.decideAction,
  finishAction: vi.fn(),
  getActionOfUser: mocks.getActionOfUser,
}));
vi.mock("@/server/modules/integrations/queries/connections", () => ({
  commitRefreshedTokens: vi.fn(),
  getConnectionOfUser: mocks.getConnectionOfUser,
  markNeedsReauth: vi.fn(),
  releaseRefreshLease: vi.fn(),
  takeRefreshLease: mocks.takeRefreshLease,
}));
vi.mock("@/server/modules/integrations/credentials", () => ({
  openCredentials: () => ({
    accessToken: "access",
    refreshToken: "refresh",
    client: { clientId: "id" },
    tokenEndpoint: "https://auth.example.test/token",
  }),
  sealCredentials: vi.fn(),
}));

const connectionOf = (
  accessTokenExpiresAt: Date | null
): IntegrationConnection =>
  ({
    id: "connection-1",
    userId: "user-1",
    provider: "linear",
    status: "active",
    accessTokenExpiresAt,
    tokenVersion: 3,
    tools: [{ name: "UpdateIssue" }],
  }) as IntegrationConnection;

const ACTION = {
  id: "action-1",
  userId: "user-1",
  provider: "linear",
  connectionId: "connection-1",
  toolName: "UpdateIssue",
  toolArguments: {},
  status: "pending",
  servicePrompt: null,
};

const fetchMock = vi.fn<typeof fetch>();
let warn = vi.spyOn(console, "warn");

beforeEach(() => {
  vi.clearAllMocks();
  mocks.sets.clear();
  vi.useFakeTimers({ now: 0 });
  warn = vi.spyOn(console, "warn").mockImplementation(() => null);
  fetchMock.mockImplementation(() =>
    Promise.resolve(Response.json({ error: "server_error" }, { status: 503 }))
  );
  vi.stubGlobal("fetch", fetchMock);
  mocks.takeRefreshLease.mockResolvedValue(true);
  mocks.getActionOfUser.mockResolvedValue(ACTION);
  mocks.decideAction.mockResolvedValue(ACTION);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const approve = () =>
  decideIntegrationAction({
    userId: "user-1",
    actionId: "action-1",
    decision: "approve",
  });

const lines = (): unknown[] => warn.mock.calls.map(([line]) => line);

describe("five parallel runs with one failed refresh", () => {
  it("are one member of the count", async () => {
    const connection = connectionOf(new Date(0));
    mocks.takeRefreshLease.mockResolvedValueOnce(true).mockResolvedValue(false);
    mocks.getConnectionOfUser.mockResolvedValue(connection);

    const runs = Promise.allSettled(
      Array.from({ length: 5 }, () =>
        runOnConnection(connection, { operation: "list" }, undefined, vi.fn())
      )
    );
    await vi.advanceTimersByTimeAsync(10_000);
    await runs;
    await Promise.all(mocks.waitUntil.mock.calls.map(([work]) => work));

    expect(mocks.waitUntil).toHaveBeenCalledOnce();
    expect([...mocks.sets.values()].map((set) => [...set])).toEqual([
      ["connection-1:0"],
    ]);
  });
});

describe("the lines of a failed approved change", () => {
  it("are the failed call and the change", async () => {
    mocks.getConnectionOfUser.mockResolvedValue(connectionOf(null));
    mocks.callMcpTool.mockRejectedValue(
      new MCPClientError({ message: "secret", statusCode: 500 })
    );

    await approve();

    expect(lines()).toEqual([
      "[integrations] call failed",
      "[integrations] change not made",
    ]);
    expect(warn.mock.calls.map(([, fields]) => fields)).toEqual([
      expect.objectContaining({ connectionId: "connection-1" }),
      expect.objectContaining({ connectionId: "connection-1" }),
    ]);
  });

  it("include the token when that was the reason", async () => {
    mocks.getConnectionOfUser.mockResolvedValue(connectionOf(new Date(0)));

    await approve();

    expect(lines()).toEqual([
      "[integrations] token not renewed",
      "[integrations] call failed",
      "[integrations] change not made",
    ]);
  });
});
