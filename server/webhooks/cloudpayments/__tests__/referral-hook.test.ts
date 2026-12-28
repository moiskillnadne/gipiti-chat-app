import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { scheduleOpsAlert } from "@/server/modules/alerts/send-ops-alert";
import { notifyReferrer } from "@/server/modules/referrals/notify-referrer";
import { reconcilePaymentReferral } from "@/server/modules/referrals/reconcile-payment-referral";
import {
  REFERRAL_HOOK_TIME_LIMIT_MS,
  reconcileReferralAfterWebhook,
} from "@/server/webhooks/cloudpayments/referral-hook";

vi.mock("@/server/db/connection", () => ({ db: {} }));
vi.mock("@/server/modules/referrals/reconcile-payment-referral", () => ({
  reconcilePaymentReferral: vi.fn(),
}));
vi.mock("@/server/modules/referrals/notify-referrer", () => ({
  notifyReferrer: vi.fn(),
}));
vi.mock("@/server/modules/alerts/send-ops-alert", () => ({
  scheduleOpsAlert: vi.fn(),
}));

const ACCOUNT_ID = "3f0c1d2e-1111-4222-8333-944455556666";

const answer = (code: number): Response => Response.json({ code });

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockReturnValue(undefined);
  vi.spyOn(console, "warn").mockReturnValue(undefined);
  vi.mocked(reconcilePaymentReferral).mockResolvedValue(null);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("reconcileReferralAfterWebhook", () => {
  it("names the payer and the payment of a pay and leaves the answer readable", async () => {
    // Arrange
    const response = answer(0);

    // Act
    await reconcileReferralAfterWebhook(
      "pay",
      { AccountId: ACCOUNT_ID, TransactionId: 7 },
      response
    );

    // Assert
    expect(reconcilePaymentReferral).toHaveBeenCalledWith({
      accountId: ACCOUNT_ID,
      paymentTransactionId: "7",
    });
    expect(await response.json()).toEqual({ code: 0 });
  });

  it("names the refunded payment of a refund, not the refund", async () => {
    // Act
    await reconcileReferralAfterWebhook(
      "refund",
      { TransactionId: 9, PaymentTransactionId: 7 },
      answer(0)
    );

    // Assert
    expect(reconcilePaymentReferral).toHaveBeenCalledWith({
      accountId: null,
      paymentTransactionId: "7",
    });
  });

  it("does nothing for a notification that was not accepted", async () => {
    // Act
    await reconcileReferralAfterWebhook(
      "pay",
      { AccountId: ACCOUNT_ID },
      answer(13)
    );

    // Assert
    expect(reconcilePaymentReferral).not.toHaveBeenCalled();
  });

  it("swallows a failure and tells the owner", async () => {
    // Arrange
    vi.mocked(reconcilePaymentReferral).mockRejectedValue(new Error("boom"));
    const response = answer(0);

    // Act
    await reconcileReferralAfterWebhook("pay", {}, response);

    // Assert
    expect(scheduleOpsAlert).toHaveBeenCalledWith(
      expect.objectContaining({ key: "referral-reconcile-failed" })
    );
    expect(await response.json()).toEqual({ code: 0 });
  });

  it("stops waiting for slow work without alerting", async () => {
    // Arrange
    vi.useFakeTimers();
    vi.mocked(reconcilePaymentReferral).mockReturnValue(
      new Promise(() => {
        // Never settles.
      })
    );

    // Act
    const hook = reconcileReferralAfterWebhook("pay", {}, answer(0));
    await vi.advanceTimersByTimeAsync(REFERRAL_HOOK_TIME_LIMIT_MS);

    // Assert
    await expect(hook).resolves.toBeUndefined();
    expect(console.warn).toHaveBeenCalledWith(
      "[referral] webhook reconcile still running",
      { type: "pay" }
    );
    expect(scheduleOpsAlert).not.toHaveBeenCalled();
  });

  it("alerts for a failure that comes after the limit", async () => {
    // Arrange
    vi.useFakeTimers();
    const work = Promise.withResolvers<null>();
    vi.mocked(reconcilePaymentReferral).mockReturnValue(work.promise);
    const hook = reconcileReferralAfterWebhook("pay", {}, answer(0));
    await vi.advanceTimersByTimeAsync(REFERRAL_HOOK_TIME_LIMIT_MS);
    await hook;

    // Act
    work.reject(new Error("late"));
    await vi.advanceTimersByTimeAsync(0);

    // Assert
    expect(scheduleOpsAlert).toHaveBeenCalledOnce();
  });

  it("does not wait for the inviter's email", async () => {
    // Arrange
    const notice = { referrerUserId: ACCOUNT_ID, bonusMinor: 15_000 };
    vi.mocked(reconcilePaymentReferral).mockResolvedValue(notice);
    vi.mocked(notifyReferrer).mockReturnValue(
      new Promise(() => {
        // A mail service that never answers.
      })
    );

    // Act
    await reconcileReferralAfterWebhook("pay", {}, answer(0));

    // Assert
    expect(notifyReferrer).toHaveBeenCalledExactlyOnceWith(notice);
  });
});
