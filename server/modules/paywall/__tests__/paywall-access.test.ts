import { describe, expect, it } from "vitest";

import {
  decidePaywallAccess,
  type PaywallAccountFacts,
} from "@/server/modules/paywall/paywall-access";

const NEVER_PAID: PaywallAccountFacts = {
  netCardPaymentsMinor: 0,
  hasSubscription: false,
  balanceCurrencyCode: "RUB",
  isTester: false,
};

describe("decidePaywallAccess", () => {
  it.each(["RUB", null])(
    "is eligible with no payment, no subscription and balance currency %s",
    (balanceCurrencyCode) => {
      const access = decidePaywallAccess({
        ...NEVER_PAID,
        balanceCurrencyCode,
      });

      expect(access).toEqual({ isEligible: true, isPreviewAllowed: false });
    }
  );

  it.each<[string, Partial<PaywallAccountFacts>]>([
    ["has paid", { netCardPaymentsMinor: 1 }],
    ["holds a subscription", { hasSubscription: true }],
    ["has a balance in another currency", { balanceCurrencyCode: "USD" }],
  ])("is not eligible when the account %s", (_condition, change) => {
    const access = decidePaywallAccess({ ...NEVER_PAID, ...change });

    expect(access.isEligible).toBe(false);
  });

  it("lets a tester who has paid preview the window only", () => {
    const access = decidePaywallAccess({
      ...NEVER_PAID,
      netCardPaymentsMinor: 100,
      isTester: true,
    });

    expect(access).toEqual({ isEligible: false, isPreviewAllowed: true });
  });
});
