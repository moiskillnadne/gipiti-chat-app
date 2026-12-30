import { MCPClientError } from "@ai-sdk/mcp";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { connectWithToken } from "@/server/modules/integrations/connect-with-token";

const mocks = vi.hoisted(() => ({
  listMcpTools: vi.fn(),
  watchServiceFailure: vi.fn(),
}));

vi.mock("@/server/modules/integrations/mcp-client", () => ({
  listMcpTools: mocks.listMcpTools,
}));
vi.mock("@/server/modules/integrations/integration-config", () => ({
  isProviderConfigured: () => true,
}));
vi.mock("@/server/modules/integrations/queries/connections", () => ({
  readAccountTokenVersion: vi.fn(),
  replaceConnection: vi.fn(),
}));
vi.mock("@/server/modules/integrations/watch-service-health", () => ({
  watchServiceFailure: mocks.watchServiceFailure,
}));

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => null);
});

describe("connectWithToken counts the service's failures", () => {
  it("but not a token the service refuses", async () => {
    mocks.listMcpTools.mockRejectedValue(
      new MCPClientError({ message: "no", statusCode: 401 })
    );

    await connectWithToken("user-1", "mpstats", "token");

    expect(mocks.watchServiceFailure).not.toHaveBeenCalled();
  });

  it.each([
    [
      "a refused request",
      new MCPClientError({ message: "no", statusCode: 400 }),
    ],
    ["a fault of ours", new Error("bug")],
  ])("but not %s", async (_case, failure) => {
    mocks.listMcpTools.mockRejectedValue(failure);

    await connectWithToken("user-1", "mpstats", "token");

    expect(mocks.watchServiceFailure).not.toHaveBeenCalled();
  });

  it.each([
    ["does not answer", () => Promise.reject(new TypeError("fetch failed"))],
    ["lists no tools", () => Promise.resolve([])],
  ])("when it %s", async (_case, answer) => {
    mocks.listMcpTools.mockImplementation(answer);

    await connectWithToken("user-1", "mpstats", "token");

    expect(mocks.watchServiceFailure).toHaveBeenCalledExactlyOnceWith(
      "mpstats",
      "user-1",
      "unavailable"
    );
  });
});
