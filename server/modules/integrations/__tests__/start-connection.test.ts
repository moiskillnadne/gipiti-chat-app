import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { startConnection } from "@/server/modules/integrations/start-connection";

const mocks = vi.hoisted(() => ({ watchServiceFailure: vi.fn() }));

vi.mock("@/server/modules/integrations/watch-service-health", () => ({
  watchServiceFailure: mocks.watchServiceFailure,
}));
vi.mock("@/server/modules/integrations/queries/oauth-states", () => ({
  insertOAuthState: vi.fn(),
}));
vi.mock("@/server/modules/integrations/sealed-secret", () => ({
  isSealingConfigured: () => true,
}));

const SECRET_PATTERN = /secret/i;
const METADATA = {
  issuer: "https://mcp.linear.app",
  authorization_endpoint: "https://mcp.linear.app/authorize",
  token_endpoint: "https://mcp.linear.app/token",
  registration_endpoint: "https://mcp.linear.app/register",
};

const fetchMock = vi.fn<typeof fetch>();

describe("startConnection refused by the service", () => {
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("logs the step and status, never the server's words", async () => {
    // Arrange
    const log = vi.spyOn(console, "error").mockReturnValue(undefined);
    fetchMock
      .mockResolvedValueOnce(Response.json(METADATA))
      .mockResolvedValueOnce(
        Response.json(
          {
            error: "Secret-Token-123",
            error_description: "secret description",
          },
          { status: 403 }
        )
      );

    // Act
    const result = await startConnection("user-1", "linear");

    // Assert
    expect(result).toEqual({ kind: "service_unavailable" });
    expect(log).toHaveBeenCalledWith(
      "[integrations] could not start a connection",
      {
        provider: "linear",
        code: "server_unavailable",
        step: "registration",
        status: 403,
        oauthError: undefined,
      }
    );
    expect(JSON.stringify(log.mock.calls)).not.toMatch(SECRET_PATTERN);
    expect(mocks.watchServiceFailure).toHaveBeenCalledExactlyOnceWith(
      "linear",
      "user-1",
      "server_unavailable"
    );
  });
});
