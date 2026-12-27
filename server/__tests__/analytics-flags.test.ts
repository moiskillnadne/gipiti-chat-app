import { beforeEach, describe, expect, it, vi } from "vitest";
import { readAnalyticsFlags } from "@/server/analytics-flags";

const flagMocks = vi.hoisted(() => ({
  isAccountRedesignEnabled: vi.fn(),
  isApiKeysEnabled: vi.fn(),
  isIntegrationsEnabled: vi.fn(),
  isMemoryEnabled: vi.fn(),
  isTopupAltPaymentsEnabled: vi.fn(),
  isVoiceInputEnabled: vi.fn(),
}));

vi.mock("@/server/flags", () => flagMocks);

describe("readAnalyticsFlags", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockReturnValue(undefined);
    flagMocks.isAccountRedesignEnabled.mockResolvedValue(false);
    flagMocks.isApiKeysEnabled.mockResolvedValue(true);
    flagMocks.isIntegrationsEnabled.mockResolvedValue(false);
    flagMocks.isMemoryEnabled.mockResolvedValue(true);
    flagMocks.isTopupAltPaymentsEnabled.mockResolvedValue(false);
    flagMocks.isVoiceInputEnabled.mockResolvedValue(true);
  });

  it("returns every user-targeted flag by name", async () => {
    const flags = await readAnalyticsFlags();

    expect(flags).toEqual({
      isAccountRedesignEnabled: false,
      isApiKeysEnabled: true,
      isIntegrationsEnabled: false,
      isMemoryEnabled: true,
      isTopupAltPaymentsEnabled: false,
      isVoiceInputEnabled: true,
    });
  });

  it("omits a flag that throws, logs it, and returns the others", async () => {
    flagMocks.isTopupAltPaymentsEnabled.mockRejectedValue(new Error("down"));

    const flags = await readAnalyticsFlags();

    expect(flags).toEqual({
      isAccountRedesignEnabled: false,
      isApiKeysEnabled: true,
      isIntegrationsEnabled: false,
      isMemoryEnabled: true,
      isVoiceInputEnabled: true,
    });
    expect(console.error).toHaveBeenCalledWith(
      "[analytics] Could not evaluate the isTopupAltPaymentsEnabled flag",
      expect.any(Error)
    );
  });
});
