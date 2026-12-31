import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET } from "@/app/api/integrations/callback/route";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  readEnabled: vi.fn(),
  finishConnection: vi.fn(),
}));

vi.mock("@/server/modules/auth/next-auth", () => ({ auth: mocks.auth }));
vi.mock("@/server/http/read-enabled-integrations", () => ({
  readEnabledIntegrations: mocks.readEnabled,
}));
vi.mock("@/server/modules/integrations/finish-connection", () => ({
  finishConnection: mocks.finishConnection,
}));
vi.mock("@/server/modules/integrations/integration-config", () => ({
  getAppOrigin: () => "https://app.test",
}));

const CALLBACK_URL =
  "https://app.test/api/integrations/callback?state=abc&code=one-time";

const callBack = async (): Promise<Response> =>
  await GET(new NextRequest(CALLBACK_URL));

describe("GET /api/integrations/callback", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.auth.mockResolvedValue({ user: { id: "user-1" } });
    mocks.readEnabled.mockResolvedValue(new Set(["linear"]));
  });

  it("returns a connected service to the account section", async () => {
    // Arrange
    mocks.finishConnection.mockResolvedValue({
      kind: "connected",
      provider: "linear",
    });

    // Act
    const response = await callBack();

    // Assert
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(
      "https://app.test/account/integrations?connected=linear"
    );
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("Referrer-Policy")).toBe("no-referrer");
    expect(mocks.finishConnection).toHaveBeenCalledWith(
      "user-1",
      { state: "abc", code: "one-time", error: null, issuer: null },
      new Set(["linear"]),
      "website"
    );
  });

  it("returns a failure there with a code of ours", async () => {
    // Arrange
    mocks.finishConnection.mockResolvedValue({
      kind: "failed",
      reason: "declined",
    });

    // Act
    const response = await callBack();

    // Assert
    expect(response.headers.get("location")).toBe(
      "https://app.test/account/integrations?failed=declined"
    );
  });

  it("sends a signed-out visitor to the login page", async () => {
    // Arrange
    mocks.auth.mockResolvedValue(null);

    // Act
    const response = await callBack();

    // Assert
    expect(response.headers.get("location")).toBe("https://app.test/login");
    expect(mocks.finishConnection).not.toHaveBeenCalled();
  });

  it("finishes nothing while every service is off", async () => {
    // Arrange
    mocks.readEnabled.mockResolvedValue(new Set());

    // Act
    const response = await callBack();

    // Assert
    expect(response.headers.get("location")).toBe("https://app.test/chat");
    expect(mocks.finishConnection).not.toHaveBeenCalled();
  });
});
