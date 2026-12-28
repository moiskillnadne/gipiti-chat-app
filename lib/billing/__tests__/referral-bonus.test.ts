import { describe, expect, it } from "vitest";

import { calculateReferralBonus } from "@/lib/billing/referral-bonus";

describe("calculateReferralBonus", () => {
  it.each([
    [50_000, 7500],
    [99_900, 15_000],
    [100_000, 15_000],
    [100_001, 15_100],
    [333_000, 50_000],
    [333_400, 50_000],
    [500_000, 50_000],
    [5_000_000, 50_000],
  ])("pays %i kopecks with %i", (paymentMinor, bonusMinor) => {
    expect(calculateReferralBonus(paymentMinor)).toBe(bonusMinor);
  });

  it.each([49_999, 100, 0, -50_000])(
    "pays nothing below the minimum (%i)",
    (paymentMinor) => {
      expect(calculateReferralBonus(paymentMinor)).toBe(0);
    }
  );
});
