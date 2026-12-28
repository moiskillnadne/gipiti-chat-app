import { beforeEach, describe, expect, it, vi } from "vitest";
import { readAnalyticsFlags } from "@/server/analytics-flags";

const flagMocks = vi.hoisted(() => ({
  isApiKeysEnabled: vi.fn(),
  isTopupAltPaymentsEnabled: vi.fn(),
  gmail: vi.fn(),
  linear: vi.fn(),
}));

vi.mock("@/server/flags", () => ({
  isApiKeysEnabled: flagMocks.isApiKeysEnabled,
  isTopupAltPaymentsEnabled: flagMocks.isTopupAltPaymentsEnabled,
  INTEGRATION_FLAGS: {
    gmail: Object.assign(flagMocks.gmail, { key: "isGmailIntegrationEnabled" }),
    linear: Object.assign(flagMocks.linear, {
      key: "isLinearIntegrationEnabled",
    }),
  },
}));

describe("readAnalyticsFlags", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockReturnValue(undefined);
    flagMocks.isApiKeysEnabled.mockResolvedValue(true);
    flagMocks.gmail.mockResolvedValue(false);
    flagMocks.linear.mockResolvedValue(true);
    flagMocks.isTopupAltPaymentsEnabled.mockResolvedValue(false);
  });

  it("returns every user-targeted flag by name", async () => {
    const flags = await readAnalyticsFlags();

    expect(flags).toEqual({
      isApiKeysEnabled: true,
      isGmailIntegrationEnabled: false,
      isLinearIntegrationEnabled: true,
      isTopupAltPaymentsEnabled: false,
    });
  });

  it("omits a flag that throws, logs it, and returns the others", async () => {
    flagMocks.isTopupAltPaymentsEnabled.mockRejectedValue(new Error("down"));

    const flags = await readAnalyticsFlags();

    expect(flags).toEqual({
      isApiKeysEnabled: true,
      isGmailIntegrationEnabled: false,
      isLinearIntegrationEnabled: true,
    });
    expect(console.error).toHaveBeenCalledWith(
      "[analytics] Could not evaluate the isTopupAltPaymentsEnabled flag",
      expect.any(Error)
    );
  });
});
