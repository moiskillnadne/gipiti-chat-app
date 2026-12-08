import { beforeEach, describe, expect, it, vi } from "vitest";

import type { User } from "@/server/db/schema";
import { getApiKeyAccess } from "@/server/modules/api-keys/get-api-key-access";
import { getBalance } from "@/server/modules/billing/balance";
import { holdsSubscription } from "@/server/modules/subscription/holds-subscription";
import { getUserById } from "@/server/modules/users/queries/get-by-id";

vi.mock("@/server/modules/billing/balance", () => ({ getBalance: vi.fn() }));
vi.mock("@/server/modules/subscription/holds-subscription", () => ({
  holdsSubscription: vi.fn(),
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

const access = (isEnabled = true) =>
  getApiKeyAccess({ userId: USER_ID, isEnabled });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getUserById).mockResolvedValue(userRow(true));
  vi.mocked(getBalance).mockResolvedValue(balanceOf(0, 5000));
  vi.mocked(holdsSubscription).mockResolvedValue(true);
});

describe("getApiKeyAccess", () => {
  it("is available for a verified user with a positive balance", async () => {
    expect(await access()).toEqual({
      state: "available",
      currencyCode: "RUB",
      email: "user@example.test",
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

  it("is subscription_required without a held subscription, before no_balance", async () => {
    // Arrange
    vi.mocked(holdsSubscription).mockResolvedValue(false);
    vi.mocked(getBalance).mockResolvedValue(null);

    // Act
    const result = await access();

    // Assert
    expect(result?.state).toBe("subscription_required");
  });

  it("is email_not_verified before subscription_required", async () => {
    // Arrange
    vi.mocked(getUserById).mockResolvedValue(userRow(false));
    vi.mocked(holdsSubscription).mockResolvedValue(false);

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
