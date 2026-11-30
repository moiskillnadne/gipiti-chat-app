import { describe, expect, it } from "vitest";

import { buildWidgetPayload } from "@/server/modules/payments/build-widget-payload";

const COMMON = {
  publicId: "pk_test_public_id",
  userId: "3f0c1b7e-7c0a-4a52-9d1b-1d2a3b4c5d6e",
  email: "user@example.test",
  currencyCode: "RUB",
  minorUnits: 2,
};

const receiptOf = (label: string, amount: number) => ({
  Items: [
    {
      label,
      price: amount,
      quantity: 1,
      amount,
      vat: 20,
      method: 4,
      object: 4,
    },
  ],
  taxationSystem: 0,
  email: "user@example.test",
  isBso: false,
  amounts: { electronic: amount, advancePayment: 0, credit: 0, provision: 0 },
});

describe("buildWidgetPayload", () => {
  it("builds the payload of a subscription as the web built it in the browser", () => {
    // Arrange
    const receipt = receiptOf("Standard", 999);

    // Act
    const payload = buildWidgetPayload({
      ...COMMON,
      sessionId: "ps_session",
      kind: "subscription",
      description: "Standard",
      amountMinor: 99_900,
      plan: {
        code: "basic_monthly",
        billingPeriod: "monthly",
        billingPeriodCount: 1,
      },
    });

    // Assert
    expect(payload).toEqual({
      publicId: "pk_test_public_id",
      scheme: "charge",
      accountId: COMMON.userId,
      email: "user@example.test",
      description: "Standard",
      amount: 999,
      currency: "RUB",
      skin: "classic",
      data: {
        sessionId: "ps_session",
        planName: "basic_monthly",
        CloudPayments: {
          CustomerReceipt: receipt,
          recurrent: {
            interval: "Month",
            period: 1,
            customerReceipt: receipt,
          },
        },
      },
    });
    expect(payload.data).not.toHaveProperty("kind");
  });

  it("builds the payload of a top-up with no recurrent block", () => {
    // Arrange
    const receipt = receiptOf("Пополнить баланс", 750);

    // Act
    const payload = buildWidgetPayload({
      ...COMMON,
      sessionId: "tu_session",
      kind: "topup",
      description: "Пополнить баланс",
      amountMinor: 75_000,
      plan: null,
    });

    // Assert
    expect(payload).toEqual({
      publicId: "pk_test_public_id",
      scheme: "charge",
      accountId: COMMON.userId,
      email: "user@example.test",
      description: "Пополнить баланс",
      amount: 750,
      currency: "RUB",
      skin: "classic",
      data: {
        kind: "topup",
        sessionId: "tu_session",
        CloudPayments: { CustomerReceipt: receipt },
      },
    });
  });

  it.each([
    ["daily", 1, { interval: "Day", period: 1 }],
    ["weekly", 2, { interval: "Week", period: 2 }],
    ["monthly", 3, { interval: "Month", period: 3 }],
    ["annual", 1, { interval: "Month", period: 12 }],
  ])(
    "bills a %s plan with the server's interval mapping",
    (billingPeriod, billingPeriodCount, expected) => {
      // Act
      const payload = buildWidgetPayload({
        ...COMMON,
        sessionId: "ps_session",
        kind: "subscription",
        description: "Plan",
        amountMinor: 500,
        plan: { code: "plan", billingPeriod, billingPeriodCount },
      });

      // Assert
      expect(payload.data.CloudPayments.recurrent).toMatchObject(expected);
    }
  );

  it("throws for a subscription without its plan", () => {
    // Act / Assert
    expect(() =>
      buildWidgetPayload({
        ...COMMON,
        sessionId: "ps_session",
        kind: "subscription",
        description: "Plan",
        amountMinor: 500,
        plan: null,
      })
    ).toThrow("needs its plan");
  });
});
