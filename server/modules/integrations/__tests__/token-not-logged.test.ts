import { inspect } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { connectWithToken } from "@/server/modules/integrations/connect-with-token";
import { replaceConnection } from "@/server/modules/integrations/queries/connections";

// The real MCP client, against a server that repeats the token it refuses.

vi.mock("@/server/modules/integrations/queries/connections", () => ({
  readAccountTokenVersion: vi.fn(),
  replaceConnection: vi.fn(),
}));
vi.mock("@/server/modules/integrations/integration-config", () => ({
  isProviderConfigured: () => true,
  MCP_CALL_TIMEOUT_MS: 5000,
}));

const TOKEN = "secret-token-123";

const logs = (["log", "info", "warn", "error", "debug", "trace"] as const).map(
  (method) => vi.spyOn(console, method)
);

const fetchMock = vi.fn<typeof fetch>();

describe("a token the service repeats in its refusal", () => {
  beforeEach(() => {
    for (const log of logs) {
      log.mockImplementation(() => null);
    }
    fetchMock.mockImplementation((input, init) => {
      const sent = new Request(input, init).headers.get("authorization");

      const answer = new Response(
        JSON.stringify({ error: `refused: ${sent}` }),
        {
          status: 401,
          headers: { "content-type": "application/json" },
        }
      );

      return Promise.resolve(answer);
    });
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("is in no console call", async () => {
    const result = await connectWithToken("user-1", "mpstats", TOKEN);

    expect(result).toEqual({ kind: "invalid_token" });
    expect(fetchMock).toHaveBeenCalled();
    expect(replaceConnection).not.toHaveBeenCalled();
    const calls = logs.flatMap((log) => log.mock.calls);
    expect(calls.length).toBeGreaterThan(0);
    expect(inspect(calls, { depth: 10 })).not.toContain(TOKEN);
  });
});
