import { beforeEach, describe, expect, it, vi } from "vitest";

import type { User } from "@/server/db/schema";
import { getApiKeyAccess } from "@/server/modules/api-keys/get-api-key-access";
import { getApiPaymentProgress } from "@/server/modules/api-keys/get-api-payment-progress";
import { getBalance } from "@/server/modules/billing/balance";
import { getUserById } from "@/server/modules/users/queries/get-by-id";

vi.mock("@/server/modules/billing/balance", () => ({ getBalance: vi.fn() }));
vi.mock("@/server/modules/api-keys/get-api-payment-progress", () => ({
  getApiPaymentProgress: vi.fn(),
}));
vi.mock("@/server/modules/users/queries/get-by-id", () => ({
  getUserById: vi.fn(),
}));

const USER_ID = "3f0c1b7e-7c0a-4a52-9d1b-1d2a3b4c5d6e";

const userRow = (isVerified: boolean): User =>
  ({
    id: USER_ID,
    email: "user@example.test",
    emailVerified: isVerified,
  }) as User;

const balanceOf = (subscriptionAmount: number, topupAmount: number) => ({
  currencyCode: "RUB",
  subscriptionAmount,
  topupAmount,
  total: subscriptionAmount + topupAmount,
});

const progressOf = (paidMinor: number) => ({
  paid: { amountMinor: paidMinor, currencyCode: "RUB" },
  required: { amountMinor: 50_000, currencyCode: "RUB" },
  isMet: paidMinor >= 50_000,
});

const access = (isEnabled = true) =>
  getApiKeyAccess({ userId: USER_ID, isEnabled });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getUserById).mockResolvedValue(userRow(true));
  vi.mocked(getBalance).mockResolvedValue(balanceOf(0, 5000));
  vi.mocked(getApiPaymentProgress).mockResolvedValue(progressOf(50_000));
});

describe("getApiKeyAccess", () => {
  it("is available for a verified user with a positive balance", async () => {
    expect(await access()).toEqual({
      state: "available",
      currencyCode: "RUB",
      email: "user@example.test",
      payments: {
        paid: { amountMinor: 50_000, currencyCode: "RUB" },
        required: { amountMinor: 50_000, currencyCode: "RUB" },
      },
    });
  });

  it("counts both pools toward the balance", async () => {
    // Arrange
    vi.mocked(getBalance).mockResolvedValue(balanceOf(100, 0));

    // Act
    const result = await access();

    // Assert
    expect(result?.state).toBe("available");
  });

  it("is disabled when the flag is off, whatever else is true", async () => {
    // Arrange
    vi.mocked(getUserById).mockResolvedValue(userRow(false));

    // Act
    const result = await access(false);

    // Assert
    expect(result?.state).toBe("disabled");
  });

  it("is email_not_verified before no_balance", async () => {
    // Arrange
    vi.mocked(getUserById).mockResolvedValue(userRow(false));
    vi.mocked(getBalance).mockResolvedValue(null);

    // Act
    const result = await access();

    // Assert
    expect(result?.state).toBe("email_not_verified");
  });

  it("is purchase_required below the paid threshold, before no_balance", async () => {
    // Arrange
    vi.mocked(getApiPaymentProgress).mockResolvedValue(progressOf(500));
    vi.mocked(getBalance).mockResolvedValue(null);

    // Act
    const result = await access();

    // Assert
    expect(result?.state).toBe("purchase_required");
    expect(result?.payments).toEqual({
      paid: { amountMinor: 500, currencyCode: "RUB" },
      required: { amountMinor: 50_000, currencyCode: "RUB" },
    });
  });

  it("reveals no payment progress while the feature is off", async () => {
    // Act
    const result = await access(false);

    // Assert
    expect(result?.payments).toBeNull();
  });

  it("is email_not_verified before purchase_required", async () => {
    // Arrange
    vi.mocked(getUserById).mockResolvedValue(userRow(false));
    vi.mocked(getApiPaymentProgress).mockResolvedValue(progressOf(500));

    // Act
    const result = await access();

    // Assert
    expect(result?.state).toBe("email_not_verified");
  });

  it.each([
    ["no balance row", null],
    ["a zero balance", balanceOf(0, 0)],
  ])("is no_balance for %s", async (_label, balance) => {
    // Arrange
    vi.mocked(getBalance).mockResolvedValue(balance);

    // Act
    const result = await access();

    // Assert
    expect(result?.state).toBe("no_balance");
    expect(result?.currencyCode).toBe(balance?.currencyCode ?? null);
  });

  it("is null when the user is gone", async () => {
    // Arrange
    vi.mocked(getUserById).mockResolvedValue(null);

    // Act
    const result = await access();

    // Assert
    expect(result).toBeNull();
  });
});
