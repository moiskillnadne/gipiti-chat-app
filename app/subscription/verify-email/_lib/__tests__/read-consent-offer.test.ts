import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  CONSENT_READ_CAP_MS,
  readConsentOffer,
} from "@/app/subscription/verify-email/_lib/read-consent-offer";

const get = vi.hoisted(() => vi.fn());

vi.mock("@/client/shared/api/orpc-client", () => ({
  api: { me: { emailPreferences: { get } } },
}));

describe("readConsentOffer", () => {
  beforeEach(() => {
    get.mockReset();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("offers the checkbox to a confirmed account that may get letters", async () => {
    get.mockResolvedValue({ isAvailable: true, isEmailVerified: true });

    await expect(readConsentOffer()).resolves.toBe(true);
  });

  it.each([
    { isAvailable: false, isEmailVerified: true },
    { isAvailable: true, isEmailVerified: false },
  ])("offers nothing for %o", async (preferences) => {
    get.mockResolvedValue(preferences);

    await expect(readConsentOffer()).resolves.toBe(false);
  });

  it("offers nothing when the read fails", async () => {
    get.mockRejectedValue(new Error("offline"));

    await expect(readConsentOffer()).resolves.toBe(false);
  });

  it("does not hold the success screen for a read that hangs", async () => {
    get.mockReturnValue(new Promise<never>(Boolean));

    const offer = readConsentOffer();
    await vi.advanceTimersByTimeAsync(CONSENT_READ_CAP_MS);

    await expect(offer).resolves.toBe(false);
  });
});
