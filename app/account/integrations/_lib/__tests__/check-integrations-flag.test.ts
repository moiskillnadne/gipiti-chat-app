import { beforeEach, describe, expect, it, vi } from "vitest";

import { checkIntegrationsFlag } from "@/app/account/integrations/_lib/check-integrations-flag";

const mocks = vi.hoisted(() => ({
  gmail: vi.fn(),
  linear: vi.fn(),
}));

vi.mock("@/server/flags", () => ({
  INTEGRATION_FLAGS: {
    gmail: Object.assign(mocks.gmail, { key: "isGmailIntegrationEnabled" }),
    linear: Object.assign(mocks.linear, { key: "isLinearIntegrationEnabled" }),
  },
}));

describe("checkIntegrationsFlag", () => {
  beforeEach(() => {
    mocks.gmail.mockReset().mockResolvedValue(false);
    mocks.linear.mockReset().mockResolvedValue(false);
    vi.spyOn(console, "error").mockReturnValue(undefined);
  });

  it("is off while every service is off", async () => {
    expect(await checkIntegrationsFlag()).toBe(false);
  });

  it("is on with one service on, even when another cannot be read", async () => {
    // Arrange
    mocks.gmail.mockRejectedValue(new Error("down"));
    mocks.linear.mockResolvedValue(true);

    // Act
    const isEnabled = await checkIntegrationsFlag();

    // Assert
    expect(isEnabled).toBe(true);
    expect(console.error).toHaveBeenCalledWith(
      "[integrations] Could not evaluate the isGmailIntegrationEnabled flag",
      expect.any(Error)
    );
  });
});
