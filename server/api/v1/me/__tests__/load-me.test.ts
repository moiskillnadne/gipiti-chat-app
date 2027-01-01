import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { loadMe } from "@/server/api/v1/me/load-me";
import { isAccountDeletionEnabled } from "@/server/flags";
import { getUserById } from "@/server/modules/users/queries/get-by-id";

vi.mock("server-only", () => ({}));
vi.mock("@/server/flags", () => ({
  isAccountDeletionEnabled: { run: vi.fn() },
}));
vi.mock("@/server/modules/users/queries/get-by-id", () => ({
  getUserById: vi.fn(),
}));
vi.mock(
  "@/server/modules/subscription/queries/get-active-user-subscription",
  () => ({ getActiveUserSubscription: vi.fn().mockResolvedValue(null) })
);
vi.mock("@/server/modules/billing/balance", () => ({
  getBalance: vi.fn().mockResolvedValue(null),
}));
vi.mock("@/server/modules/billing/currencies", () => ({
  getMinorUnits: vi.fn().mockResolvedValue(2),
}));
vi.mock("@/server/modules/referrals/has-first-payment-bonus", () => ({
  hasFirstPaymentBonus: vi.fn().mockResolvedValue(false),
}));

const USER_ID = "user-1";

describe("features.accountDeletion of GET /me", () => {
  beforeEach(() => {
    vi.mocked(getUserById).mockResolvedValue({
      id: USER_ID,
      email: "user@example.test",
      emailVerified: true,
      isTester: false,
      signupBonusWithheldReason: null,
    } as Awaited<ReturnType<typeof getUserById>>);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([true, false])("is %s when the flag says so", async (isEnabled) => {
    // Arrange
    vi.mocked(isAccountDeletionEnabled.run).mockResolvedValue(isEnabled);

    // Act
    const me = await loadMe(USER_ID);

    // Assert
    expect(me?.features.accountDeletion).toBe(isEnabled);
    expect(isAccountDeletionEnabled.run).toHaveBeenCalledWith({
      identify: { user: { id: USER_ID } },
    });
  });

  it("is false, with one log line, when the flag cannot be read", async () => {
    // Arrange
    vi.mocked(isAccountDeletionEnabled.run).mockRejectedValue(
      new TypeError("no flags")
    );
    const warn = vi.spyOn(console, "warn").mockReturnValue(undefined);

    // Act
    const me = await loadMe(USER_ID);

    // Assert
    expect(me?.features.accountDeletion).toBe(false);
    expect(warn.mock.calls).toEqual([
      [
        "[account-deletion] could not read the flag",
        { flag: "isAccountDeletionEnabled", errorName: "TypeError" },
      ],
    ]);
  });
});
