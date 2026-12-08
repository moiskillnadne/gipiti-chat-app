import { describe, expect, it } from "vitest";

import type { Subscription, UserSubscription } from "@/server/db/schema";

import { toLogSafePlan, toLogSafeUserSubscription } from "../log-safe-rows";

const CARD_TOKEN = "tk_0123456789abcdef0123456789abcdef";
const CARD_MASK = "Visa ****4242";

const USER_SUBSCRIPTION_ROW: UserSubscription = {
  id: "5d6f0c1a-1111-4222-8333-444455556666",
  userId: "0b8f3c1e-6a0d-4c57-9d0e-2f1a5b7c9d11",
  subscriptionId: "9a8b7c6d-aaaa-4bbb-8ccc-ddddeeeeffff",
  currencyCode: "RUB",
  status: "active",
  currentPeriodStart: new Date("2026-11-08T09:15:00.000Z"),
  currentPeriodEnd: new Date("2026-12-08T09:15:00.000Z"),
  nextBillingDate: new Date("2026-12-08T09:15:00.000Z"),
  cancelAtPeriodEnd: false,
  externalSubscriptionId: "sc_8cf8a9338fb8ebf7202b08d09c938",
  cardToken: CARD_TOKEN,
  cardMask: CARD_MASK,
  lastPaymentDate: new Date("2026-11-08T09:15:00.000Z"),
  lastPaymentAmount: 99_000,
  createdAt: new Date("2026-10-08T09:15:00.000Z"),
  updatedAt: new Date("2026-11-08T09:15:00.000Z"),
  cancelledAt: null,
};

const PLAN_ROW: Subscription = {
  id: "9a8b7c6d-aaaa-4bbb-8ccc-ddddeeeeffff",
  code: "plus_monthly",
  displayName: "Plus",
  billingPeriod: "monthly",
  billingPeriodCount: 1,
  isActive: true,
  createdAt: new Date("2026-01-01T00:00:00.000Z"),
  updatedAt: new Date("2026-01-01T00:00:00.000Z"),
};

describe("toLogSafeUserSubscription", () => {
  it("returns the ids, status and dates, and only whether a token is stored", () => {
    const logSafeRow = toLogSafeUserSubscription(USER_SUBSCRIPTION_ROW);

    expect(logSafeRow).toEqual({
      id: USER_SUBSCRIPTION_ROW.id,
      userId: USER_SUBSCRIPTION_ROW.userId,
      subscriptionId: USER_SUBSCRIPTION_ROW.subscriptionId,
      status: "active",
      externalSubscriptionId: "sc_8cf8a9338fb8ebf7202b08d09c938",
      currentPeriodEnd: USER_SUBSCRIPTION_ROW.currentPeriodEnd,
      nextBillingDate: USER_SUBSCRIPTION_ROW.nextBillingDate,
      cancelAtPeriodEnd: false,
      hasCardToken: true,
    });
  });

  it("writes neither the card token nor the card mask when serialised", () => {
    const logLine = JSON.stringify(
      toLogSafeUserSubscription(USER_SUBSCRIPTION_ROW),
      null,
      2
    );

    expect(logLine).not.toContain(CARD_TOKEN);
    expect(logLine).not.toContain(CARD_MASK);
    expect(logLine).not.toContain("4242");
  });

  it("says no token is stored for a row without one", () => {
    const logSafeRow = toLogSafeUserSubscription({
      ...USER_SUBSCRIPTION_ROW,
      cardToken: null,
    });

    expect(logSafeRow?.hasCardToken).toBe(false);
  });

  it("returns null when no row was found", () => {
    expect(toLogSafeUserSubscription(null)).toBeNull();
  });
});

describe("toLogSafePlan", () => {
  it("returns the id, code and active flag of a plan", () => {
    expect(toLogSafePlan(PLAN_ROW)).toEqual({
      id: PLAN_ROW.id,
      code: "plus_monthly",
      isActive: true,
    });
  });

  it("returns null when no plan was found", () => {
    expect(toLogSafePlan(null)).toBeNull();
  });
});
