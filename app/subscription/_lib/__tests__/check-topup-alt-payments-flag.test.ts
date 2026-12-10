import { afterEach, describe, expect, it, vi } from "vitest";

import { checkTopupAltPaymentsFlag } from "@/app/subscription/_lib/check-topup-alt-payments-flag";

const { isTopupAltPaymentsEnabled } = vi.hoisted(() => ({
  isTopupAltPaymentsEnabled: vi.fn(),
}));

vi.mock("@/server/flags", () => ({ isTopupAltPaymentsEnabled }));

describe("checkTopupAltPaymentsFlag", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    isTopupAltPaymentsEnabled.mockReset();
  });

  it("is true when the flag is on", async () => {
    isTopupAltPaymentsEnabled.mockResolvedValue(true);

    expect(await checkTopupAltPaymentsFlag()).toBe(true);
  });

  it("is false when the flag is off", async () => {
    isTopupAltPaymentsEnabled.mockResolvedValue(false);

    expect(await checkTopupAltPaymentsFlag()).toBe(false);
  });

  it("counts a flag that throws as off and logs it", async () => {
    const consoleError = vi.spyOn(console, "error").mockReturnValue(undefined);
    isTopupAltPaymentsEnabled.mockRejectedValue(new Error("flags down"));

    expect(await checkTopupAltPaymentsFlag()).toBe(false);
    expect(consoleError).toHaveBeenCalledOnce();
  });
});
