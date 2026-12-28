import { beforeEach, describe, expect, it, vi } from "vitest";

import { finishConnection } from "@/server/modules/integrations/finish-connection";
import { OAuthRequestError } from "@/server/modules/integrations/oauth-client";

const mocks = vi.hoisted(() => ({
  consumeState: vi.fn(),
  exchangeCode: vi.fn(),
  replaceConnection: vi.fn(),
  openFlow: vi.fn(),
  listTools: vi.fn(),
}));

vi.mock("@/server/modules/integrations/oauth-flow-secret", () => ({
  openOAuthFlow: mocks.openFlow,
}));
vi.mock("@/server/modules/integrations/mcp-client", () => ({
  listMcpTools: mocks.listTools,
}));
vi.mock("@/server/modules/integrations/credentials", () => ({
  sealCredentials: () => "sealed-credentials",
}));

vi.mock("@/server/modules/integrations/queries/oauth-states", () => ({
  consumeOAuthState: mocks.consumeState,
}));
vi.mock("@/server/modules/integrations/queries/connections", () => ({
  replaceConnection: mocks.replaceConnection,
}));
vi.mock(
  "@/server/modules/integrations/oauth-client",
  async (importOriginal) => ({
    ...(await importOriginal<object>()),
    exchangeCode: mocks.exchangeCode,
    hashState: (state: string) => `hash-${state}`,
  })
);

describe("finishConnection", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.consumeState.mockResolvedValue({
      provider: "gmail",
      sealedPayload: "sealed",
    });
  });

  it("refuses a switched-off service before the code is exchanged", async () => {
    // Act
    const result = await finishConnection(
      "user-1",
      { state: "abc", code: "code-1", error: null, issuer: null },
      new Set(["linear"])
    );

    // Assert
    expect(result).toEqual({
      kind: "failed",
      provider: "gmail",
      reason: "service_unavailable",
    });
    expect(mocks.consumeState).toHaveBeenCalledWith("hash-abc", "user-1");
    expect(mocks.exchangeCode).not.toHaveBeenCalled();
    expect(mocks.replaceConnection).not.toHaveBeenCalled();
  });
});

describe("finishConnection with an issuer that has a path", () => {
  const issuer = "https://mcp.kaiten.ru/auth";
  const finishAs = (answeredIssuer: string) =>
    finishConnection(
      "user-1",
      { state: "abc", code: "code-1", error: null, issuer: answeredIssuer },
      new Set(["kaiten"])
    );

  beforeEach(() => {
    vi.resetAllMocks();
    mocks.consumeState.mockResolvedValue({
      provider: "kaiten",
      sealedPayload: "sealed",
    });
    mocks.openFlow.mockReturnValue({
      client: { clientId: "id" },
      server: { issuer, tokenEndpoint: `${issuer}/token` },
    });
    mocks.exchangeCode.mockResolvedValue({ accessToken: "access" });
    mocks.listTools.mockResolvedValue([]);
  });

  it("connects when the answer names it exactly", async () => {
    const result = await finishAs(issuer);

    expect(result).toEqual({ kind: "connected", provider: "kaiten" });
  });

  it.each([
    "https://mcp.kaiten.ru",
    "https://mcp.kaiten.ru/auth/",
    "https://mcp.kaiten.ru/AUTH",
  ])("refuses %s before the code is exchanged", async (answeredIssuer) => {
    const result = await finishAs(answeredIssuer);

    expect(result).toMatchObject({ kind: "failed", reason: "expired" });
    expect(mocks.exchangeCode).not.toHaveBeenCalled();
  });

  it("logs the step, status and error of a refused code", async () => {
    const log = vi.spyOn(console, "error").mockReturnValue(undefined);
    mocks.exchangeCode.mockRejectedValue(
      new OAuthRequestError("server_unavailable", "answered 401", {
        step: "token",
        status: 401,
        oauthError: "invalid_client",
      })
    );

    await finishAs(issuer);

    expect(log).toHaveBeenCalledWith(
      "[integrations] could not finish a connection",
      {
        provider: "kaiten",
        code: "server_unavailable",
        step: "token",
        status: 401,
        oauthError: "invalid_client",
        errorName: "OAuthRequestError",
      }
    );
    log.mockRestore();
  });
});
