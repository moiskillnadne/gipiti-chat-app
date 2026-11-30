import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Subscription, User, UserSubscription } from "@/server/db/schema";
import { getBalance } from "@/server/modules/billing/balance";
import { getMinorUnits } from "@/server/modules/billing/currencies";
import {
  getSubscriptionByCode,
  priceForCurrency,
} from "@/server/modules/billing/subscriptions";
import { checkIntentEligibility } from "@/server/modules/payments/check-intent-eligibility";
import { getLatestSubscription } from "@/server/modules/subscription/get-latest-subscription";

vi.mock("@/server/db/connection", () => ({ db: {} }));
vi.mock("@/server/modules/billing/balance", () => ({ getBalance: vi.fn() }));
vi.mock("@/server/modules/billing/currencies", () => ({
  getMinorUnits: vi.fn(),
}));
vi.mock("@/server/modules/billing/subscriptions", () => ({
  getSubscriptionByCode: vi.fn(),
  priceForCurrency: vi.fn(),
}));
vi.mock("@/server/modules/subscription/get-latest-subscription", () => ({
  getLatestSubscription: vi.fn(),
}));

const FUTURE = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000);
const PAST = new Date(Date.now() - 24 * 60 * 60 * 1000);

const user = (overrides: Partial<User> = {}): User =>
  ({ id: "user-1", isTester: false, ...overrides }) as User;

const plan = (overrides: Partial<Subscription> = {}): Subscription =>
  ({
    id: "plan-1",
    code: "basic_monthly",
    isActive: true,
    billingPeriod: "monthly",
    billingPeriodCount: 1,
    ...overrides,
  }) as Subscription;

const latest = (overrides: Partial<UserSubscription>) =>
  ({
    subscription: {
      status: "active",
      cancelAtPeriodEnd: false,
      currentPeriodEnd: FUTURE,
      ...overrides,
    } as UserSubscription,
    code: "basic_monthly",
    displayName: null,
    billingPeriod: "monthly" as const,
  }) satisfies Awaited<ReturnType<typeof getLatestSubscription>>;

const SUBSCRIPTION_REQUEST = {
  kind: "subscription",
  planCode: "basic_monthly",
} as const;

const topupRequest = (amountMinor: number) =>
  ({ kind: "topup", amountMinor }) as const;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getSubscriptionByCode).mockResolvedValue(plan());
  vi.mocked(priceForCurrency).mockResolvedValue(99_900);
  vi.mocked(getLatestSubscription).mockResolvedValue(null);
  vi.mocked(getBalance).mockResolvedValue({
    currencyCode: "RUB",
    subscriptionAmount: 0,
    topupAmount: 0,
    total: 0,
  });
  vi.mocked(getMinorUnits).mockResolvedValue(2);
});

describe("checkIntentEligibility for a subscription", () => {
  it("is eligible at the catalog price", async () => {
    // Act
    const result = await checkIntentEligibility({
      user: user(),
      request: SUBSCRIPTION_REQUEST,
      isTopupEnabled: false,
    });

    // Assert
    expect(result).toMatchObject({
      status: "eligible",
      kind: "subscription",
      amountMinor: 99_900,
      currencyCode: "RUB",
    });
    expect(priceForCurrency).toHaveBeenCalledWith("plan-1", "RUB");
  });

  it.each([
    ["an unknown plan", null],
    ["an inactive plan", plan({ isActive: false })],
  ])("answers invalid_plan for %s", async (_name, found) => {
    // Arrange
    vi.mocked(getSubscriptionByCode).mockResolvedValue(found);

    // Act
    const result = await checkIntentEligibility({
      user: user(),
      request: SUBSCRIPTION_REQUEST,
      isTopupEnabled: false,
    });

    // Assert
    expect(result).toEqual({ status: "invalid_plan" });
  });

  it("answers invalid_plan for a plan with no RUB price", async () => {
    // Arrange
    vi.mocked(priceForCurrency).mockResolvedValue(null);

    // Act
    const result = await checkIntentEligibility({
      user: user(),
      request: SUBSCRIPTION_REQUEST,
      isTopupEnabled: false,
    });

    // Assert
    expect(result).toEqual({ status: "invalid_plan" });
  });

  it("answers invalid_plan for any plan when the balance is not in RUB", async () => {
    // Arrange
    vi.mocked(getBalance).mockResolvedValue({
      currencyCode: "USD",
      subscriptionAmount: 0,
      topupAmount: 0,
      total: 0,
    });

    // Act
    const result = await checkIntentEligibility({
      user: user(),
      request: SUBSCRIPTION_REQUEST,
      isTopupEnabled: false,
    });

    // Assert
    expect(result).toEqual({ status: "invalid_plan" });
  });

  it("treats a missing balance as RUB for a subscription", async () => {
    // Arrange
    vi.mocked(getBalance).mockResolvedValue(null);

    // Act
    const result = await checkIntentEligibility({
      user: user(),
      request: SUBSCRIPTION_REQUEST,
      isTopupEnabled: false,
    });

    // Assert
    expect(result.status).toBe("eligible");
  });

  it("answers invalid_plan, not a different reason, for a tester plan and a non-tester", async () => {
    // Arrange
    vi.mocked(getSubscriptionByCode).mockResolvedValue(
      plan({ code: "tester_paid" })
    );

    // Act
    const result = await checkIntentEligibility({
      user: user({ isTester: false }),
      request: { kind: "subscription", planCode: "tester_paid" },
      isTopupEnabled: false,
    });

    // Assert
    expect(result).toEqual({ status: "invalid_plan" });
  });

  it("sells a tester plan to a tester", async () => {
    // Arrange
    vi.mocked(getSubscriptionByCode).mockResolvedValue(
      plan({ code: "tester_paid" })
    );

    // Act
    const result = await checkIntentEligibility({
      user: user({ isTester: true }),
      request: { kind: "subscription", planCode: "tester_paid" },
      isTopupEnabled: false,
    });

    // Assert
    expect(result.status).toBe("eligible");
  });

  it.each([
    ["active", { status: "active" }],
    [
      "cancelled with time left",
      { status: "active", cancelAtPeriodEnd: true, currentPeriodEnd: FUTURE },
    ],
  ] as [string, Partial<UserSubscription>][])(
    "answers already_subscribed for a %s subscription",
    async (_name, row) => {
      // Arrange
      vi.mocked(getLatestSubscription).mockResolvedValue(latest(row));

      // Act
      const result = await checkIntentEligibility({
        user: user(),
        request: SUBSCRIPTION_REQUEST,
        isTopupEnabled: false,
      });

      // Assert
      expect(result).toEqual({ status: "already_subscribed" });
    }
  );

  it.each([
    ["past_due", { status: "past_due" }],
    ["expired", { status: "expired" }],
    ["cancelled", { status: "cancelled" }],
    [
      "cancelled with no time left",
      { status: "active", cancelAtPeriodEnd: true, currentPeriodEnd: PAST },
    ],
  ] as [string, Partial<UserSubscription>][])(
    "lets an account with a %s subscription buy",
    async (_name, row) => {
      // Arrange
      vi.mocked(getLatestSubscription).mockResolvedValue(latest(row));

      // Act
      const result = await checkIntentEligibility({
        user: user(),
        request: SUBSCRIPTION_REQUEST,
        isTopupEnabled: false,
      });

      // Assert
      expect(result.status).toBe("eligible");
    }
  );
});

describe("checkIntentEligibility for a top-up", () => {
  beforeEach(() => {
    vi.mocked(getLatestSubscription).mockResolvedValue(latest({}));
  });

  it("is eligible for a whole number of major units inside the bounds", async () => {
    // Act
    const result = await checkIntentEligibility({
      user: user(),
      request: topupRequest(75_000),
      isTopupEnabled: true,
    });

    // Assert
    expect(result).toEqual({
      status: "eligible",
      kind: "topup",
      amountMinor: 75_000,
      currencyCode: "RUB",
    });
  });

  it("answers topup_unavailable while the feature is off", async () => {
    // Act
    const result = await checkIntentEligibility({
      user: user(),
      request: topupRequest(75_000),
      isTopupEnabled: false,
    });

    // Assert
    expect(result).toEqual({ status: "topup_unavailable" });
  });

  it("answers topup_unavailable for a balance that is not in RUB", async () => {
    // Arrange
    vi.mocked(getBalance).mockResolvedValue({
      currencyCode: "USD",
      subscriptionAmount: 0,
      topupAmount: 0,
      total: 0,
    });

    // Act
    const result = await checkIntentEligibility({
      user: user(),
      request: topupRequest(75_000),
      isTopupEnabled: true,
    });

    // Assert
    expect(result).toEqual({ status: "topup_unavailable" });
  });

  it.each([
    ["no subscription", null],
    ["an expired one", latest({ status: "expired" })],
    [
      "a cancelled one with no time left",
      latest({ cancelAtPeriodEnd: true, currentPeriodEnd: PAST }),
    ],
  ])(
    "answers subscription_required for an account with %s",
    async (_name, found) => {
      // Arrange
      vi.mocked(getLatestSubscription).mockResolvedValue(found);

      // Act
      const result = await checkIntentEligibility({
        user: user(),
        request: topupRequest(75_000),
        isTopupEnabled: true,
      });

      // Assert
      expect(result).toEqual({ status: "subscription_required" });
    }
  );

  it.each([
    ["a past_due account", latest({ status: "past_due" })],
    [
      "a cancelled one with time left",
      latest({ cancelAtPeriodEnd: true, currentPeriodEnd: FUTURE }),
    ],
  ])("lets %s top up", async (_name, found) => {
    // Arrange
    vi.mocked(getLatestSubscription).mockResolvedValue(found);

    // Act
    const result = await checkIntentEligibility({
      user: user(),
      request: topupRequest(75_000),
      isTopupEnabled: true,
    });

    // Assert
    expect(result.status).toBe("eligible");
  });

  it.each([
    ["not a whole number of major units", 75_050],
    ["below the minimum", 49_900],
    ["above the maximum", 5_000_100],
    ["zero", 0],
    ["negative", -50_000],
  ])(
    "answers invalid_amount with the bounds for an amount that is %s",
    async (_name, amountMinor) => {
      // Act
      const result = await checkIntentEligibility({
        user: user(),
        request: topupRequest(amountMinor),
        isTopupEnabled: true,
      });

      // Assert
      expect(result).toEqual({
        status: "invalid_amount",
        min: { amountMinor: 50_000, currencyCode: "RUB" },
        max: { amountMinor: 5_000_000, currencyCode: "RUB" },
      });
    }
  );

  it("gives a tester the lowered minimum", async () => {
    // Act
    const result = await checkIntentEligibility({
      user: user({ isTester: true }),
      request: topupRequest(100),
      isTopupEnabled: true,
    });

    // Assert
    expect(result.status).toBe("eligible");
  });
});
