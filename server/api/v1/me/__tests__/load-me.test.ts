import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { loadMe, ME_FLAG_TIMEOUT_MS } from "@/server/api/v1/me/load-me";
import { isAccountDeletionEnabled } from "@/server/flags";
import { readAccountDeletionFlag } from "@/server/http/read-account-deletion-flag";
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
    vi.useRealTimers();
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

  it("is false at the cap, with one log line and nothing left behind", async () => {
    // Arrange
    vi.useFakeTimers();
    let failLate: (error: Error) => void = () => {
      // Replaced by the promise below.
    };
    vi.mocked(isAccountDeletionEnabled.run).mockReturnValue(
      new Promise<boolean>((_resolve, reject) => {
        failLate = reject;
      })
    );
    const warn = vi.spyOn(console, "warn").mockReturnValue(undefined);

    // Act
    const pending = loadMe(USER_ID);
    await vi.advanceTimersByTimeAsync(ME_FLAG_TIMEOUT_MS);
    const me = await pending;
    failLate(new Error("too late"));
    await vi.runAllTimersAsync();

    // Assert
    expect(me?.features.accountDeletion).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    expect(warn.mock.calls).toEqual([
      [
        "[account-deletion] could not read the flag",
        { flag: "isAccountDeletionEnabled", errorName: "FlagTimeoutError" },
      ],
    ]);
  });

  it("waits longer than the cap when none is given, as deletion does", async () => {
    // Arrange
    vi.useFakeTimers();
    vi.mocked(isAccountDeletionEnabled.run).mockReturnValue(
      new Promise<boolean>((resolve) => {
        setTimeout(() => resolve(true), ME_FLAG_TIMEOUT_MS * 3);
      })
    );

    // Act
    const pending = readAccountDeletionFlag(USER_ID);
    await vi.advanceTimersByTimeAsync(ME_FLAG_TIMEOUT_MS * 3);

    // Assert
    expect(await pending).toBe(true);
  });
});
