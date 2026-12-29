import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { loadUsdRubRate } from "@/app/(landing)/landing-v2/_lib/load-usd-rub-rate";

const getLatestFxRateMock = vi.hoisted(() => vi.fn());

vi.mock("@/server/modules/billing/fx", () => ({
  getLatestFxRate: getLatestFxRateMock,
}));

beforeEach(() => {
  vi.stubEnv("POSTGRES_URL", "postgres://placeholder");
  vi.stubEnv("NODE_ENV", "production");
  vi.spyOn(console, "error").mockImplementation(() => {
    // Keeps the expected errors out of the test output.
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("loadUsdRubRate", () => {
  it("returns the cached rate", async () => {
    getLatestFxRateMock.mockResolvedValue(82);

    await expect(loadUsdRubRate()).resolves.toBe(82);
  });

  it("falls back while building when the rate cannot be read", async () => {
    vi.stubEnv("NEXT_PHASE", "phase-production-build");
    getLatestFxRateMock.mockRejectedValue(new Error("down"));

    await expect(loadUsdRubRate()).resolves.toBeNull();
  });

  it("throws while revalidating, so that the last good page stays", async () => {
    vi.stubEnv("NEXT_PHASE", "");
    getLatestFxRateMock.mockRejectedValue(new Error("down"));

    await expect(loadUsdRubRate()).rejects.toThrow("down");
  });
});
