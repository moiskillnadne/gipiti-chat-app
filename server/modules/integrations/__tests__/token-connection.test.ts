import { MCPClientError } from "@ai-sdk/mcp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { IntegrationConnection } from "@/server/db/schema";
import { disconnectIntegration } from "@/server/modules/integrations/disconnect-integration";
import {
  deleteConnection,
  getConnectionOfUser,
  markNeedsReauth,
  takeRefreshLease,
} from "@/server/modules/integrations/queries/connections";
import { runOnConnection } from "@/server/modules/integrations/run-on-connection";

vi.mock("@/server/modules/integrations/queries/connections", () => ({
  commitRefreshedTokens: vi.fn(),
  deleteConnection: vi.fn(),
  getConnectionOfUser: vi.fn(),
  listConnectionsOfUser: vi.fn(async () => []),
  markNeedsReauth: vi.fn(),
  releaseRefreshLease: vi.fn(),
  takeRefreshLease: vi.fn(),
}));
vi.mock("@/server/modules/integrations/credentials", () => ({
  openCredentials: () => ({ kind: "token", accessToken: "pasted" }),
  sealCredentials: vi.fn(),
}));

const CONNECTION = {
  id: "connection-1",
  userId: "user-1",
  provider: "mpstats",
  status: "active",
  sealedCredentials: "sealed",
  accessTokenExpiresAt: null,
  tokenVersion: 0,
  tools: [{ name: "search" }],
} as IntegrationConnection;
const RUN = { operation: "call", toolName: "search" } as const;

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => null);
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("a connection by a pasted token", () => {
  it("is not refreshed: a 401 ends the access after one request", async () => {
    const run = vi.fn(() =>
      Promise.reject(
        new MCPClientError({ message: "unauthorized", statusCode: 401 })
      )
    );

    await expect(
      runOnConnection(CONNECTION, RUN, undefined, run)
    ).rejects.toMatchObject({ code: "needs_reauth" });

    expect(run).toHaveBeenCalledTimes(1);
    expect(markNeedsReauth).toHaveBeenCalledExactlyOnceWith("connection-1", 0);
    expect(takeRefreshLease).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("is only deleted when disconnected: nothing is revoked", async () => {
    vi.mocked(getConnectionOfUser).mockResolvedValue(CONNECTION);

    await disconnectIntegration("user-1", "mpstats");

    expect(deleteConnection).toHaveBeenCalledWith("user-1", "connection-1");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
