import { beforeEach, describe, expect, it, vi } from "vitest";
import { readAnalyticsFlags } from "@/server/analytics-flags";

const flagMocks = vi.hoisted(() => ({
  isApiKeysEnabled: vi.fn(),
  isProjectsRedesignEnabled: vi.fn(),
  isTopupAltPaymentsEnabled: vi.fn(),
  isVoiceInputEnabled: vi.fn(),
}));

vi.mock("@/server/flags", () => flagMocks);

describe("readAnalyticsFlags", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockReturnValue(undefined);
    flagMocks.isApiKeysEnabled.mockResolvedValue(true);
    flagMocks.isProjectsRedesignEnabled.mockResolvedValue(false);
    flagMocks.isTopupAltPaymentsEnabled.mockResolvedValue(false);
    flagMocks.isVoiceInputEnabled.mockResolvedValue(true);
  });

  it("returns every user-targeted flag by name", async () => {
    const flags = await readAnalyticsFlags();

    expect(flags).toEqual({
      isApiKeysEnabled: true,
      isProjectsRedesignEnabled: false,
      isTopupAltPaymentsEnabled: false,
      isVoiceInputEnabled: true,
    });
  });

  it("omits a flag that throws, logs it, and returns the others", async () => {
    flagMocks.isTopupAltPaymentsEnabled.mockRejectedValue(new Error("down"));

    const flags = await readAnalyticsFlags();

    expect(flags).toEqual({
      isApiKeysEnabled: true,
      isProjectsRedesignEnabled: false,
      isVoiceInputEnabled: true,
    });
    expect(console.error).toHaveBeenCalledWith(
      "[analytics] Could not evaluate the isTopupAltPaymentsEnabled flag",
      expect.any(Error)
    );
  });
});
