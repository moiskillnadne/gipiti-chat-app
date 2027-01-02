import { describe, expect, it } from "vitest";

import { resolveBalanceViewState } from "@/app/account/_lib/balance-view-state";
import type { SubscriptionDto } from "@/client/shared/api/types";

const activeSubscription: SubscriptionDto = {
  planCode: "basic_monthly",
  displayName: "Базовый",
  billingPeriod: "monthly",
  status: "active",
  state: "active",
  currentPeriodStart: "2026-11-01T09:00:00.000Z",
  currentPeriodEnd: "2026-12-01T09:00:00.000Z",
  cancelAtPeriodEnd: false,
  cancelledAt: null,
  price: { amountMinor: 99_000, currencyCode: "RUB" },
  discount: null,
  discountOffer: null,
  nextPayment: {
    date: "2026-12-01T09:00:00.000Z",
    amount: { amountMinor: 99_000, currencyCode: "RUB" },
  },
  cardMask: "Visa ****4242",
};

describe("resolveBalanceViewState", () => {
  it("uses the API's state and layers the balance on top", () => {
    // Arrange
    const cancelled = { ...activeSubscription, state: "cancelled" };

    // Act
    const states = [
      resolveBalanceViewState(activeSubscription, 500_000),
      resolveBalanceViewState(activeSubscription, 0),
      resolveBalanceViewState(cancelled, 0),
      resolveBalanceViewState(null, 100),
      resolveBalanceViewState(null, 0),
    ];

    // Assert
    expect(states).toEqual([
      "active",
      "low",
      "cancelled",
      "free_with_balance",
      "free_zero",
    ]);
  });

  it("reads a state a newer server adds as the free tier", () => {
    // Arrange
    const unknown = { ...activeSubscription, state: "paused" };

    // Act
    const state = resolveBalanceViewState(unknown, 100);

    // Assert
    expect(state).toBe("free_with_balance");
  });
});
