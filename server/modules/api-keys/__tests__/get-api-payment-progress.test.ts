import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  buildApiPaymentProgress,
  getApiPaymentProgress,
} from "@/server/modules/api-keys/get-api-payment-progress";
import { getMinorUnits } from "@/server/modules/billing/currencies";
import { sumNetCardPaymentsMinor } from "@/server/modules/billing/queries/sum-net-card-payments";

vi.mock("@/server/modules/billing/currencies", () => ({
  getMinorUnits: vi.fn(),
}));
vi.mock("@/server/modules/billing/queries/sum-net-card-payments", () => ({
  sumNetCardPaymentsMinor: vi.fn(),
}));

const USER_ID = "3f0c1b7e-7c0a-4a52-9d1b-1d2a3b4c5d6e";

describe("buildApiPaymentProgress", () => {
  it.each([
    [0, false],
    [49_999, false],
    [50_000, true],
    [120_000, true],
  ])("with %i paid of 50000 the threshold is met: %s", (paidMinor, isMet) => {
    // Act
    const progress = buildApiPaymentProgress({
      paidMinor,
      requiredMinor: 50_000,
    });

    // Assert
    expect(progress).toEqual({
      paid: { amountMinor: paidMinor, currencyCode: "RUB" },
      required: { amountMinor: 50_000, currencyCode: "RUB" },
      isMet,
    });
  });
});

describe("getApiPaymentProgress", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getMinorUnits).mockResolvedValue(2);
  });

  it("requires 500 rubles in the minor units of RUB", async () => {
    // Arrange
    vi.mocked(sumNetCardPaymentsMinor).mockResolvedValue(10_000);

    // Act
    const progress = await getApiPaymentProgress(USER_ID);

    // Assert
    expect(getMinorUnits).toHaveBeenCalledWith("RUB");
    expect(progress.required.amountMinor).toBe(50_000);
    expect(progress.paid.amountMinor).toBe(10_000);
    expect(progress.isMet).toBe(false);
  });

  it("is met once the net payments reach the threshold", async () => {
    // Arrange
    vi.mocked(sumNetCardPaymentsMinor).mockResolvedValue(50_000);

    // Act
    const progress = await getApiPaymentProgress(USER_ID);

    // Assert
    expect(progress.isMet).toBe(true);
  });
});
