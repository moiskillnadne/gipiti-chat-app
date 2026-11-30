import { beforeEach, describe, expect, it, vi } from "vitest";

import type { PaymentIntent } from "@/server/db/schema";
import { checkPaymentStatusRateLimit } from "@/server/http/rate-limit";
import { getBalance } from "@/server/modules/billing/balance";
import { getPaymentIntentStatus } from "@/server/modules/payments/get-payment-intent-status";
import { findIntentOfUser } from "@/server/modules/payments/queries/find-intent-of-user";
import { getSubscriptionSummary } from "@/server/modules/subscription/get-subscription-summary";

vi.mock("@/server/http/rate-limit", () => ({
  checkPaymentStatusRateLimit: vi.fn(),
  getRateLimitResetSeconds: (reset?: number) =>
    reset ? Math.ceil((reset - Date.now()) / 1000) : 0,
}));
vi.mock("@/server/modules/billing/balance", () => ({ getBalance: vi.fn() }));
vi.mock("@/server/modules/payments/queries/find-intent-of-user", () => ({
  findIntentOfUser: vi.fn(),
}));
vi.mock("@/server/modules/subscription/get-subscription-summary", () => ({
  getSubscriptionSummary: vi.fn(),
}));

const NOW = new Date("2026-03-04T05:00:00.000Z");
const USER_ID = "user-1";
const INTENT_ID = "intent-1";
const BALANCE = {
  currencyCode: "RUB",
  subscriptionAmount: 0,
  topupAmount: 75_000,
  total: 75_000,
};

const intentRow = (overrides: Partial<PaymentIntent> = {}): PaymentIntent => ({
  id: INTENT_ID,
  sessionId: "tu_abc",
  userId: USER_ID,
  kind: "topup",
  subscriptionId: null,
  currencyCode: "RUB",
  amount: 75_000,
  status: "pending",
  externalTransactionId: null,
  externalSubscriptionId: null,
  failureReason: null,
  idempotencyKey: null,
  metadata: null,
  expiresAt: new Date(NOW.getTime() + 10 * 60 * 1000),
  createdAt: NOW,
  updatedAt: NOW,
  ...overrides,
});

const foundIntent = (overrides: Partial<PaymentIntent> = {}) =>
  vi
    .mocked(findIntentOfUser)
    .mockResolvedValue({ intent: intentRow(overrides), plan: null });

const ask = () =>
  getPaymentIntentStatus({ userId: USER_ID, intentId: INTENT_ID, now: NOW });

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(checkPaymentStatusRateLimit).mockResolvedValue({ success: true });
  vi.mocked(getBalance).mockResolvedValue(BALANCE);
});

describe("getPaymentIntentStatus", () => {
  it("is rate limited by user id", async () => {
    // Arrange
    vi.mocked(checkPaymentStatusRateLimit).mockResolvedValue({
      success: false,
      reset: NOW.getTime() + 7000,
    });
    vi.useFakeTimers();
    vi.setSystemTime(NOW);

    // Act
    const result = await ask();

    // Assert
    expect(result).toEqual({ result: "rate_limited", retryAfterSeconds: 7 });
    expect(checkPaymentStatusRateLimit).toHaveBeenCalledWith(USER_ID);
    expect(findIntentOfUser).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it("answers not_found for an intent that is missing or another user's", async () => {
    // Arrange
    vi.mocked(findIntentOfUser).mockResolvedValue(null);

    // Act
    const result = await ask();

    // Assert
    expect(result).toEqual({ result: "not_found" });
    expect(findIntentOfUser).toHaveBeenCalledWith({
      userId: USER_ID,
      intentId: INTENT_ID,
    });
  });

  it("reads a pending intent past its deadline as expired", async () => {
    // Arrange
    foundIntent({ expiresAt: new Date(NOW.getTime() - 1) });

    // Act
    const result = await ask();

    // Assert
    expect(result).toMatchObject({
      result: "found",
      status: "expired",
      failureCode: null,
      subscription: null,
      balance: null,
    });
  });

  it("reads a stored expired intent the same way", async () => {
    // Arrange
    foundIntent({ status: "expired" });

    // Act
    const result = await ask();

    // Assert
    expect(result).toMatchObject({ result: "found", status: "expired" });
  });

  it("leaves a pending intent that is still payable as pending", async () => {
    // Arrange
    foundIntent();

    // Act
    const result = await ask();

    // Assert
    expect(result).toMatchObject({
      result: "found",
      status: "pending",
      balance: null,
    });
    expect(getBalance).not.toHaveBeenCalled();
  });

  it("gives the balance of a succeeded top-up and no subscription", async () => {
    // Arrange
    foundIntent({ status: "succeeded" });

    // Act
    const result = await ask();

    // Assert
    expect(result).toMatchObject({
      result: "found",
      status: "succeeded",
      balance: BALANCE,
      subscription: null,
    });
    expect(getSubscriptionSummary).not.toHaveBeenCalled();
  });

  it("gives the subscription and the balance of a succeeded subscription payment", async () => {
    // Arrange
    const summary = { planCode: "basic_monthly" } as Awaited<
      ReturnType<typeof getSubscriptionSummary>
    >;
    vi.mocked(getSubscriptionSummary).mockResolvedValue(summary);
    foundIntent({ status: "succeeded", kind: "subscription" });

    // Act
    const result = await ask();

    // Assert
    expect(result).toMatchObject({
      result: "found",
      subscription: summary,
      balance: BALANCE,
    });
  });

  it("gives a failure code for a failed intent", async () => {
    // Arrange
    foundIntent({
      status: "failed",
      failureReason: "Insufficient funds (code: 5051)",
    });

    // Act
    const result = await ask();

    // Assert
    expect(result).toMatchObject({
      result: "found",
      status: "failed",
      failureCode: "declined",
    });
  });
});
