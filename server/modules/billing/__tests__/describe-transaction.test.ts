import { describe, expect, it, vi } from "vitest";

import {
  type DescribableTransaction,
  describeTransaction,
} from "@/server/modules/billing/describe-transaction";

// The function is pure; the charge rule it reuses sits beside a query.
vi.mock("@/server/db/connection", () => ({ db: {} }));

const row = (
  overrides: Partial<DescribableTransaction>
): DescribableTransaction => ({
  type: "subscription_renewal",
  amount: 0,
  subscriptionBalanceAfter: 0,
  referenceId: null,
  metadata: null,
  isCardCharge: false,
  ...overrides,
});

const NOTHING = {
  isSubscriptionEnd: false,
  chargedMinor: null,
  burnedMinor: null,
  refundedMinor: null,
  repaidMinor: null,
};

describe("describeTransaction", () => {
  it("reads a paid renewal's charge and what burned", () => {
    // Act
    const facts = describeTransaction(
      row({
        amount: 89_000,
        subscriptionBalanceAfter: 99_000,
        referenceId: "payment-1",
        isCardCharge: true,
      })
    );

    // Assert
    expect(facts).toEqual({
      ...NOTHING,
      chargedMinor: 99_000,
      burnedMinor: 10_000,
    });
  });

  it.each([52_880, 0])(
    "reads the end of a subscription with %i in the pool",
    (previous) => {
      // Act
      const facts = describeTransaction(row({ amount: -previous }));

      // Assert
      expect(facts).toEqual({
        ...NOTHING,
        isSubscriptionEnd: true,
        burnedMinor: previous || null,
      });
    }
  );

  it("does not take a tester's card-less renewal for a charge or an end", () => {
    // Act
    const facts = describeTransaction(
      row({
        amount: 99_000,
        subscriptionBalanceAfter: 99_000,
        referenceId: "subscription-1",
      })
    );

    // Assert
    expect(facts).toEqual(NOTHING);
  });

  it("reads what went back to the card and what paid the debt", () => {
    expect(
      describeTransaction(
        row({ type: "refund", metadata: { refundedAmount: 100_000 } })
      ).refundedMinor
    ).toBe(100_000);
    expect(
      describeTransaction(
        row({ type: "debt_repayment", metadata: { repaidAmount: 23_000 } })
      ).repaidMinor
    ).toBe(23_000);
  });

  it("burns nothing for a row that is not a pool reset", () => {
    expect(
      describeTransaction(row({ type: "usage_debit", amount: -500 }))
    ).toEqual(NOTHING);
  });
});

describe("describeTransaction of a discounted renewal", () => {
  it("reads what the card paid, not what was credited", () => {
    // Act
    const facts = describeTransaction(
      row({
        amount: 99_900,
        subscriptionBalanceAfter: 99_900,
        metadata: { chargedMinor: 69_900 },
        isCardCharge: true,
      })
    );

    // Assert
    expect(facts.chargedMinor).toBe(69_900);
  });
});
