import { ORPCError } from "@orpc/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { SubscriptionDto } from "@/client/shared/api/types";
import { getTranslations } from "@/lib/i18n/translate";

const mocks = vi.hoisted(() => ({
  redirect: vi.fn((path: string): never => {
    throw new Error(`NEXT_REDIRECT:${path}`);
  }),
}));

vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));

import { resolveBalanceViewState } from "@/app/subscription/_lib/balance-view-state";
import { toBillingPeriodKey } from "@/app/subscription/_lib/billing-period";
import { buildPlanCardData } from "@/app/subscription/_lib/build-plan-card-data";
import { withLoginRedirect } from "@/app/subscription/_lib/with-login-redirect";

const NOW = new Date("2026-11-10T09:00:00.000Z");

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

describe("toBillingPeriodKey", () => {
  it("keeps a known period and reads an unknown one as monthly", () => {
    // Arrange / Act / Assert
    expect(toBillingPeriodKey("annual")).toBe("annual");
    expect(toBillingPeriodKey("quarterly")).toBe("monthly");
  });
});

describe("buildPlanCardData", () => {
  it("formats the price, the next payment and its amount from the DTO", async () => {
    // Arrange
    const t = await getTranslations("auth.subscription.balance");

    // Act
    const data = buildPlanCardData({
      subscription: activeSubscription,
      state: "active",
      minorUnits: 2,
      now: NOW,
      t,
    });

    // Assert
    expect(data.displayName).toBe("Базовый");
    expect(data.formattedPrice).toBe("990\u00A0₽/мес");
    expect(data.nextPaymentAmount).toBe("990\u00A0₽");
    expect(data.nextPaymentDate).toContain("1 декабря 2026");
    expect(data.cardMask).toBe("Visa ****4242");
  });

  it("has no next payment for a cancelled subscription and no amount when past due", async () => {
    // Arrange
    const t = await getTranslations("auth.subscription.balance");
    const cancelled = { ...activeSubscription, nextPayment: null };
    const pastDue = {
      ...activeSubscription,
      nextPayment: { date: "2026-11-12T09:00:00.000Z", amount: null },
    };

    // Act
    const cancelledData = buildPlanCardData({
      subscription: cancelled,
      state: "cancelled",
      minorUnits: 2,
      now: NOW,
      t,
    });
    const pastDueData = buildPlanCardData({
      subscription: pastDue,
      state: "past_due",
      minorUnits: 2,
      now: NOW,
      t,
    });

    // Assert
    expect(cancelledData.nextPaymentDate).toBeNull();
    expect(cancelledData.nextPaymentAmount).toBeNull();
    expect(pastDueData.nextPaymentDate).not.toBeNull();
    expect(pastDueData.nextPaymentAmount).toBeNull();
  });

  it("shows a dash for a plan with no price in the currency", async () => {
    // Arrange
    const t = await getTranslations("auth.subscription.balance");

    // Act
    const data = buildPlanCardData({
      subscription: { ...activeSubscription, price: null },
      state: "active",
      minorUnits: 2,
      now: NOW,
      t,
    });

    // Assert
    expect(data.formattedPrice).toBe("—/мес");
  });
});

describe("withLoginRedirect", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns what the load returns", async () => {
    // Act
    const result = await withLoginRedirect(() => Promise.resolve("data"));

    // Assert
    expect(result).toBe("data");
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it("sends the visitor to the login page on a 401 from the API", async () => {
    // Arrange
    const load = () =>
      Promise.reject(new ORPCError("UNAUTHORIZED", { status: 401 }));

    // Act
    const outcome = withLoginRedirect(load);

    // Assert
    await expect(outcome).rejects.toThrow("NEXT_REDIRECT:/login");
    expect(mocks.redirect).toHaveBeenCalledWith("/login");
  });

  it("rethrows any other error unchanged", async () => {
    // Arrange
    const failure = new ORPCError("INTERNAL_SERVER_ERROR", { status: 500 });

    // Act
    const outcome = withLoginRedirect(() => Promise.reject(failure));

    // Assert
    await expect(outcome).rejects.toBe(failure);
    expect(mocks.redirect).not.toHaveBeenCalled();
  });
});
