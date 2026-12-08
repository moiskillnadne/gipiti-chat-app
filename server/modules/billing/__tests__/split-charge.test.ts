import { describe, expect, it } from "vitest";

import { splitCharge } from "../split-charge";

describe("splitCharge", () => {
  it("drains the subscription pool, then the top-up pool", () => {
    // Arrange / Act
    const split = splitCharge({
      amount: 100,
      subscriptionAmount: 30,
      topupAmount: 500,
      debtLimitMinor: 0,
    });

    // Assert
    expect(split).toMatchObject({
      fromSubscription: 30,
      fromTopup: 70,
      debtAmount: 0,
      shortfallAmount: 0,
      totalCharged: 100,
      newSubscription: 0,
      newTopup: 430,
    });
  });

  it("floors the shortfall when no debt is allowed", () => {
    const split = splitCharge({
      amount: 100,
      subscriptionAmount: 10,
      topupAmount: 20,
      debtLimitMinor: 0,
    });

    expect(split).toMatchObject({
      totalCharged: 30,
      shortfallAmount: 70,
      newTopup: 0,
    });
  });

  it("takes the shortfall into debt within the limit", () => {
    const split = splitCharge({
      amount: 100,
      subscriptionAmount: 10,
      topupAmount: 20,
      debtLimitMinor: 1000,
    });

    expect(split).toMatchObject({
      debtAmount: 70,
      shortfallAmount: 0,
      totalCharged: 100,
      newSubscription: 0,
      newTopup: -70,
    });
  });

  it("floors only the part past the debt limit", () => {
    const split = splitCharge({
      amount: 1500,
      subscriptionAmount: 0,
      topupAmount: 200,
      debtLimitMinor: 1000,
    });

    expect(split).toMatchObject({
      fromTopup: 200,
      debtAmount: 1000,
      shortfallAmount: 300,
      totalCharged: 1200,
      newTopup: -1000,
    });
  });

  it("leaves only the remaining room when the pool is already in debt", () => {
    const split = splitCharge({
      amount: 500,
      subscriptionAmount: 0,
      topupAmount: -800,
      debtLimitMinor: 1000,
    });

    expect(split).toMatchObject({
      fromTopup: 0,
      debtAmount: 200,
      shortfallAmount: 300,
      newTopup: -1000,
    });
  });

  it("never goes past the limit when the pool is at it", () => {
    const split = splitCharge({
      amount: 50,
      subscriptionAmount: 0,
      topupAmount: -1000,
      debtLimitMinor: 1000,
    });

    expect(split).toMatchObject({
      totalCharged: 0,
      shortfallAmount: 50,
      newTopup: -1000,
    });
  });

  it("does not turn a debit into a credit on a negative pool without debt", () => {
    const split = splitCharge({
      amount: 100,
      subscriptionAmount: 30,
      topupAmount: -50,
      debtLimitMinor: 0,
    });

    expect(split).toMatchObject({
      fromSubscription: 30,
      fromTopup: 0,
      debtAmount: 0,
      shortfallAmount: 70,
      totalCharged: 30,
      newSubscription: 0,
      newTopup: -50,
    });
  });
});
