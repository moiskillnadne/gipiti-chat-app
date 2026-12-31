import { beforeEach, describe, expect, it, vi } from "vitest";

import { finishConnection } from "@/server/modules/integrations/finish-connection";
import { OAuthRequestError } from "@/server/modules/integrations/oauth-client";

const mocks = vi.hoisted(() => ({
  consumeState: vi.fn(),
  exchangeCode: vi.fn(),
  replaceConnection: vi.fn(),
  openFlow: vi.fn(),
  listTools: vi.fn(),
  watchServiceFailure: vi.fn(),
}));

vi.mock("@/server/modules/integrations/watch-service-health", () => ({
  watchServiceFailure: mocks.watchServiceFailure,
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
  readAccountTokenVersion: vi.fn(),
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

  it("does not take an app's attempt for the website", async () => {
    // Arrange
    const warn = vi.spyOn(console, "warn").mockReturnValue(undefined);

    // Act
    const result = await finishConnection(
      "user-1",
      {
        state: "app.integration.random",
        code: "code-1",
        error: null,
        issuer: null,
      },
      new Set(["gmail"]),
      "website"
    );

    // Assert
    expect(result).toEqual({
      kind: "failed",
      provider: null,
      reason: "expired",
    });
    expect(mocks.consumeState).not.toHaveBeenCalled();
    expect(warn.mock.calls).toEqual([
      [
        "[integrations] could not finish a connection",
        { provider: null, reason: "expired", cause: "wrong_kind" },
      ],
    ]);
    warn.mockRestore();
  });

  it("refuses a switched-off service before the code is exchanged", async () => {
    // Act
    const result = await finishConnection(
      "user-1",
      { state: "abc", code: "code-1", error: null, issuer: null },
      new Set(["linear"]),
      "website"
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
      new Set(["kaiten"]),
      "website"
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
        reason: "service_unavailable",
        cause: "exception",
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

describe("finishConnection logs every failure once", () => {
  const issuer = "https://mcp.kaiten.ru/auth";
  const callback = {
    state: "secret-state",
    code: "secret-code",
    error: null,
    issuer: null,
  };
  const LINE = "[integrations] could not finish a connection";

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
  });

  const finishLogged = async (
    params: Partial<Record<keyof typeof callback, string | null>>,
    enabled: "gmail" | "kaiten" | "linear" = "kaiten"
  ) => {
    const warn = vi.spyOn(console, "warn").mockReturnValue(undefined);
    const error = vi.spyOn(console, "error").mockReturnValue(undefined);
    await finishConnection(
      "user-1",
      { ...callback, ...params },
      new Set([enabled]),
      "website"
    );
    const lines = { warn: [...warn.mock.calls], error: [...error.mock.calls] };
    warn.mockRestore();
    error.mockRestore();

    return lines;
  };

  it.each([
    ["a callback without a state", { state: null }, "no_state"],
    [
      "the user's refusal",
      { code: null, error: "access_denied" },
      "service_error",
    ],
    ["no code and no error", { code: null }, "no_code"],
  ])("warns about %s", async (_case, params, cause) => {
    const lines = await finishLogged(params);

    expect(lines.error).toEqual([]);
    expect(lines.warn).toEqual([[LINE, expect.objectContaining({ cause })]]);
  });

  it("warns about a state that is unknown or was used", async () => {
    mocks.consumeState.mockResolvedValue(null);

    const lines = await finishLogged({});

    expect(lines.warn).toEqual([
      [LINE, { provider: null, reason: "expired", cause: "unknown_state" }],
    ]);
  });

  it.each([
    ["the service's error", { error: "invalid_scope" }, "service_error"],
    ["another issuer", { issuer: "https://elsewhere.test" }, "issuer_mismatch"],
  ])("reports %s as an error", async (_case, params, cause) => {
    const lines = await finishLogged(params);

    expect(lines.warn).toEqual([]);
    expect(lines.error).toEqual([[LINE, expect.objectContaining({ cause })]]);
  });

  it("reports a switched-off service", async () => {
    const lines = await finishLogged({}, "linear");

    expect(lines.error).toEqual([
      [LINE, expect.objectContaining({ cause: "switched_off" })],
    ]);
  });

  it("warns about unticked permissions", async () => {
    mocks.consumeState.mockResolvedValue({
      provider: "gmail",
      sealedPayload: "sealed",
    });
    mocks.exchangeCode.mockResolvedValue({ grantedScopes: [] });

    const lines = await finishLogged({}, "gmail");

    expect(lines.error).toEqual([]);
    expect(lines.warn).toEqual([
      [
        LINE,
        {
          provider: "gmail",
          reason: "missing_permissions",
          cause: "missing_scopes",
        },
      ],
    ]);
  });

  it("logs nothing of a free-text error", async () => {
    const lines = await finishLogged({
      error: "Some free text <secret-code>",
    });

    expect(lines.warn).toEqual([]);
    expect(lines.error).toStrictEqual([
      [
        LINE,
        {
          provider: "kaiten",
          reason: "service_unavailable",
          cause: "service_error",
          oauthError: undefined,
        },
      ],
    ]);
  });

  it("does not log a foreign issuer", async () => {
    const lines = await finishLogged({
      issuer: "https://secret-issuer.test",
    });

    expect(lines.warn).toEqual([]);
    expect(lines.error).toStrictEqual([
      [
        LINE,
        { provider: "kaiten", reason: "expired", cause: "issuer_mismatch" },
      ],
    ]);
  });

  it("logs nothing of a failed exchange's message", async () => {
    mocks.exchangeCode.mockRejectedValue(
      new OAuthRequestError("server_unavailable", "secret-code refused", {
        step: "token",
        status: 500,
      })
    );

    const lines = await finishLogged({});

    expect(lines.warn).toEqual([]);
    expect(lines.error).toStrictEqual([
      [
        LINE,
        {
          provider: "kaiten",
          reason: "service_unavailable",
          cause: "exception",
          code: "server_unavailable",
          step: "token",
          status: 500,
          oauthError: undefined,
          errorName: "OAuthRequestError",
        },
      ],
    ]);
  });
});

describe("finishConnection counts the service's failures", () => {
  const finishWith = (error: string | null, code: string | null) =>
    finishConnection(
      "user-1",
      { state: "abc", code, error, issuer: null },
      new Set(["kaiten"]),
      "website"
    );

  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, "warn").mockReturnValue(undefined);
    vi.spyOn(console, "error").mockReturnValue(undefined);
    mocks.consumeState.mockResolvedValue({
      provider: "kaiten",
      sealedPayload: "sealed",
    });
    mocks.openFlow.mockReturnValue({ client: {}, server: {} });
  });

  it.each([
    ["a decline", "access_denied", null],
    ["no code", null, null],
  ])("but not %s", async (_case, error, code) => {
    await finishWith(error, code);

    expect(mocks.watchServiceFailure).not.toHaveBeenCalled();
  });

  it("an error of the service", async () => {
    await finishWith("server_error", null);

    expect(mocks.watchServiceFailure).toHaveBeenCalledExactlyOnceWith(
      "kaiten",
      "user-1",
      "unavailable"
    );
  });

  it("a failed code exchange", async () => {
    mocks.exchangeCode.mockRejectedValue(
      new OAuthRequestError("server_unavailable", "answered 500")
    );

    await finishWith(null, "code-1");

    expect(mocks.watchServiceFailure).toHaveBeenCalledExactlyOnceWith(
      "kaiten",
      "user-1",
      "server_unavailable"
    );
  });

  it.each([
    ["a refused code", new OAuthRequestError("grant_rejected", "answered 400")],
    ["a fault of ours", new Error("database")],
  ])("but not %s", async (_case, failure) => {
    mocks.exchangeCode.mockRejectedValue(failure);

    await finishWith(null, "code-1");

    expect(mocks.watchServiceFailure).not.toHaveBeenCalled();
  });
});
