import { inspect } from "node:util";
import { MCPClientError } from "@ai-sdk/mcp";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { connectWithToken } from "@/server/modules/integrations/connect-with-token";
import { isProviderConfigured } from "@/server/modules/integrations/integration-config";
import { listMcpTools } from "@/server/modules/integrations/mcp-client";
import { replaceConnection } from "@/server/modules/integrations/queries/connections";

vi.mock("@/server/modules/integrations/mcp-client", () => ({
  listMcpTools: vi.fn(),
}));
vi.mock("@/server/modules/integrations/queries/connections", () => ({
  readAccountTokenVersion: vi.fn(),
  replaceConnection: vi.fn(),
}));
vi.mock("@/server/modules/integrations/credentials", () => ({
  sealCredentials: vi.fn(() => "sealed"),
}));
vi.mock("@/server/modules/integrations/integration-config", () => ({
  isProviderConfigured: vi.fn(() => true),
}));

const TOKEN = "secret-token-123";

/** A refusal whose message repeats the token, as a careless server might. */
const refusal = (statusCode: number): Error =>
  new MCPClientError({ message: `bad token ${TOKEN}`, statusCode });

const logs = (["log", "info", "warn", "error", "debug"] as const).map(
  (method) => vi.spyOn(console, method)
);

beforeEach(() => {
  vi.clearAllMocks();
  for (const log of logs) {
    log.mockImplementation(() => null);
  }
  vi.mocked(listMcpTools).mockResolvedValue([
    { name: "get_item", inputSchema: { type: "object" } },
  ]);
});
const readLogs = (): string =>
  inspect(
    logs.flatMap((log) => log.mock.calls),
    { depth: 10 }
  );

describe("connectWithToken", () => {
  it("reads the tools with the token and stores it sealed", async () => {
    const result = await connectWithToken(
      "user-1",
      "mpstats",
      `Bearer ${TOKEN}`
    );

    expect(result).toEqual({ kind: "connected" });
    expect(listMcpTools).toHaveBeenCalledWith({
      serverUrl: "https://mcp.mpstats.io/mcp",
      scheme: "Bearer",
      accessToken: TOKEN,
      abortSignal: undefined,
    });
    expect(replaceConnection).toHaveBeenCalledWith(
      undefined,
      expect.objectContaining({
        userId: "user-1",
        provider: "mpstats",
        accountLabel: null,
        sealedCredentials: "sealed",
        accessTokenExpiresAt: null,
      })
    );
    expect(inspect(vi.mocked(replaceConnection).mock.calls)).not.toContain(
      TOKEN
    );
  });

  it("stores nothing for a malformed token and sends nothing", async () => {
    const result = await connectWithToken("user-1", "mpstats", "two words");

    expect(result).toEqual({ kind: "invalid_token" });
    expect(listMcpTools).not.toHaveBeenCalled();
    expect(replaceConnection).not.toHaveBeenCalled();
  });

  it.each([401, 403])(
    "takes a %i of the service as a refused token",
    async (status) => {
      vi.mocked(listMcpTools).mockRejectedValue(refusal(status));

      const result = await connectWithToken("user-1", "mpstats", TOKEN);

      expect(result).toEqual({ kind: "invalid_token" });
      expect(replaceConnection).not.toHaveBeenCalled();
      expect(readLogs()).not.toContain(TOKEN);
    }
  );

  it.each([
    ["a 500", refusal(500)],
    ["a 404", refusal(404)],
    ["a lost connection", new TypeError(`fetch failed for ${TOKEN}`)],
  ])("takes %s as an unavailable service", async (_case, failure) => {
    vi.mocked(listMcpTools).mockRejectedValue(failure);

    const result = await connectWithToken("user-1", "mpstats", TOKEN);

    expect(result).toEqual({ kind: "service_unavailable" });
    expect(replaceConnection).not.toHaveBeenCalled();
    expect(readLogs()).not.toContain(TOKEN);
  });

  it("stores nothing when the service lists no tool", async () => {
    vi.mocked(listMcpTools).mockResolvedValue([]);

    const result = await connectWithToken("user-1", "mpstats", TOKEN);

    expect(result).toEqual({ kind: "service_unavailable" });
    expect(replaceConnection).not.toHaveBeenCalled();
  });

  it("does not take a token for a service with a consent screen", async () => {
    const result = await connectWithToken("user-1", "linear", TOKEN);

    expect(result).toEqual({ kind: "not_configured" });
    expect(listMcpTools).not.toHaveBeenCalled();
  });

  it("is not configured without the sealing key", async () => {
    vi.mocked(isProviderConfigured).mockReturnValueOnce(false);

    const result = await connectWithToken("user-1", "mpstats", TOKEN);

    expect(result).toEqual({ kind: "not_configured" });
    expect(listMcpTools).not.toHaveBeenCalled();
  });
});
