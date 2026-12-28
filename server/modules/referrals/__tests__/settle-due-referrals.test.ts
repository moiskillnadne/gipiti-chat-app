import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { notifyReferrer } from "@/server/modules/referrals/notify-referrer";
import {
  findDueReferralIds,
  findRefundedReferralIds,
  findUnrecordedPaymentReferralIds,
} from "@/server/modules/referrals/queries/find-referrals-to-settle";
import { reconcileReferral } from "@/server/modules/referrals/reconcile-referral";
import {
  PAYOUT_TIME_BUDGET_MS,
  settleDueReferrals,
} from "@/server/modules/referrals/settle-due-referrals";

vi.mock("@/server/modules/referrals/notify-referrer", () => ({
  notifyReferrer: vi.fn(),
}));
vi.mock("@/server/modules/referrals/queries/find-referrals-to-settle", () => ({
  findDueReferralIds: vi.fn(),
  findRefundedReferralIds: vi.fn(),
  findUnrecordedPaymentReferralIds: vi.fn(),
}));
vi.mock("@/server/modules/referrals/reconcile-referral", () => ({
  reconcileReferral: vi.fn(),
}));

const notice = { referrerUserId: "referrer-1", bonusMinor: 15_000 };

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.mocked(findDueReferralIds).mockResolvedValue(["first", "second"]);
  vi.mocked(findUnrecordedPaymentReferralIds).mockResolvedValue(["third"]);
  vi.mocked(findRefundedReferralIds).mockResolvedValue(["first"]);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("settleDueReferrals", () => {
  it("takes no new referral after the time budget and says how many are left", async () => {
    // Arrange
    vi.mocked(reconcileReferral).mockImplementation(() => {
      vi.advanceTimersByTime(PAYOUT_TIME_BUDGET_MS);
      return Promise.resolve(null);
    });

    // Act
    const result = await settleDueReferrals();

    // Assert
    expect(result).toEqual({
      processedCount: 1,
      failedCount: 0,
      remainingCount: 2,
    });
  });

  it("goes on paying while an email is still being sent", async () => {
    // Arrange
    const firstEmail = Promise.withResolvers<void>();
    vi.mocked(notifyReferrer).mockReturnValueOnce(firstEmail.promise);
    vi.mocked(reconcileReferral).mockResolvedValue(notice);

    // Act
    const run = settleDueReferrals();
    await vi.advanceTimersByTimeAsync(0);
    const paidWhileSending = vi.mocked(reconcileReferral).mock.calls.length;
    firstEmail.resolve();
    await run;

    // Assert
    expect(paidWhileSending).toBe(3);
    expect(notifyReferrer).toHaveBeenCalledTimes(3);
  });
});
