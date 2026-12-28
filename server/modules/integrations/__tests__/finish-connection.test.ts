import { beforeEach, describe, expect, it, vi } from "vitest";

import { finishConnection } from "@/server/modules/integrations/finish-connection";

const mocks = vi.hoisted(() => ({
  consumeState: vi.fn(),
  exchangeCode: vi.fn(),
  replaceConnection: vi.fn(),
}));

vi.mock("@/server/modules/integrations/queries/oauth-states", () => ({
  consumeOAuthState: mocks.consumeState,
}));
vi.mock("@/server/modules/integrations/queries/connections", () => ({
  replaceConnection: mocks.replaceConnection,
}));
vi.mock("@/server/modules/integrations/oauth-client", () => ({
  exchangeCode: mocks.exchangeCode,
  hashState: (state: string) => `hash-${state}`,
  OAuthRequestError: class extends Error {},
}));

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
