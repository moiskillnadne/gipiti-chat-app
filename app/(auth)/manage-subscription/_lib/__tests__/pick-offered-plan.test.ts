import { describe, expect, it } from "vitest";

import { getOfferPeriodTextKeys } from "@/app/(auth)/manage-subscription/_lib/offer-period";
import { pickOfferedPlan } from "@/app/(auth)/manage-subscription/_lib/pick-offered-plan";
import type { PlanDto } from "@/client/shared/api/types";

const plan = (overrides: Partial<PlanDto> & { code: string }): PlanDto => ({
  displayName: overrides.code,
  billingPeriod: "monthly",
  billingPeriodCount: 1,
  prices: [{ amountMinor: 99_900, currencyCode: "RUB" }],
  ...overrides,
});

describe("pickOfferedPlan", () => {
  it("offers the only plan a regular user is returned", () => {
    // Arrange
    const plans = [plan({ code: "basic_monthly", displayName: "Standard" })];

    // Act
    const offer = pickOfferedPlan(plans);

    // Assert
    expect(offer).toEqual({
      code: "basic_monthly",
      displayName: "Standard",
      billingPeriod: "monthly",
      billingPeriodCount: 1,
      price: { amountMinor: 99_900, currencyCode: "RUB" },
    });
  });

  it("offers the shorter-period plan to a tester, whatever the order", () => {
    // Arrange
    const monthly = plan({ code: "basic_monthly" });
    const daily = plan({
      code: "tester_paid",
      billingPeriod: "daily",
      prices: [{ amountMinor: 500, currencyCode: "RUB" }],
    });

    // Act and Assert
    expect(pickOfferedPlan([monthly, daily])?.code).toBe("tester_paid");
    expect(pickOfferedPlan([daily, monthly])?.code).toBe("tester_paid");
  });

  it("takes the lower price when the periods are equal", () => {
    // Arrange
    const plans = [
      plan({
        code: "dear",
        prices: [{ amountMinor: 99_900, currencyCode: "RUB" }],
      }),
      plan({
        code: "cheap",
        prices: [{ amountMinor: 49_900, currencyCode: "RUB" }],
      }),
    ];

    // Act and Assert
    expect(pickOfferedPlan(plans)?.code).toBe("cheap");
  });

  it("shows the RUB price of a plan priced in several currencies", () => {
    // Arrange
    const plans = [
      plan({
        code: "multi",
        prices: [
          { amountMinor: 999, currencyCode: "USD" },
          { amountMinor: 99_900, currencyCode: "RUB" },
        ],
      }),
    ];

    // Act and Assert
    expect(pickOfferedPlan(plans)?.price).toEqual({
      amountMinor: 99_900,
      currencyCode: "RUB",
    });
  });

  it("skips a plan that has no RUB price", () => {
    // Arrange
    const plans = [
      plan({
        code: "usd_only",
        billingPeriod: "daily",
        prices: [{ amountMinor: 5, currencyCode: "USD" }],
      }),
      plan({ code: "basic_monthly" }),
    ];

    // Act and Assert
    expect(pickOfferedPlan(plans)?.code).toBe("basic_monthly");
  });

  it("offers nothing when nothing can be bought", () => {
    // Act and Assert
    expect(pickOfferedPlan([])).toBeNull();
  });
});

describe("getOfferPeriodTextKeys", () => {
  it.each([
    ["daily", "perDay", "eachDay"],
    ["weekly", "perWeek", "eachWeek"],
    ["monthly", "perMonth", "eachMonth"],
    ["annual", "perYear", "eachYear"],
  ])("names a %s plan", (billingPeriod, per, each) => {
    // Act and Assert
    expect(
      getOfferPeriodTextKeys({ billingPeriod, billingPeriodCount: 1 })
    ).toEqual({
      per,
      each,
    });
  });

  it.each([
    ["a count other than one", "monthly", 2],
    ["a period the page does not know", "quarterly", 1],
  ])(
    "uses the generic words for %s",
    (_label, billingPeriod, billingPeriodCount) => {
      // Act and Assert
      expect(
        getOfferPeriodTextKeys({ billingPeriod, billingPeriodCount })
      ).toEqual({
        per: "perPeriod",
        each: "eachPeriod",
      });
    }
  );
});
