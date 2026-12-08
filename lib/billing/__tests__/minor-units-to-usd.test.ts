import { describe, expect, it } from "vitest";

import { API_USAGE_MARKUP, USAGE_MARKUP } from "../constants";
import { minorUnitsToUsd, usdToMinorUnits } from "../money";

describe("minorUnitsToUsd", () => {
  it("returns zero for an empty or negative amount", () => {
    const pricing = { fxRate: 90, minorUnits: 2, markup: API_USAGE_MARKUP };

    expect(minorUnitsToUsd({ minorAmount: 0, ...pricing })).toBe(0);
    expect(minorUnitsToUsd({ minorAmount: -5, ...pricing })).toBe(0);
  });

  it("inverts a charge that has an exact answer", () => {
    // 100 RUB at 100 RUB/USD and x1.5 is 100 / 100 / 1.5 USD, rounded down.
    const usdCost = minorUnitsToUsd({
      minorAmount: 10_000,
      fxRate: 100,
      minorUnits: 2,
      markup: API_USAGE_MARKUP,
    });

    expect(usdCost).toBeCloseTo(100 / 100 / 1.5, 9);
    expect(usdCost).toBeLessThanOrEqual(100 / 100 / 1.5);
  });

  it("defaults to the chat markup", () => {
    const usdCost = minorUnitsToUsd({
      minorAmount: 20_000,
      fxRate: 100,
      minorUnits: 2,
    });

    expect(usdCost).toBeCloseTo(200 / 100 / USAGE_MARKUP, 9);
  });

  it("never charges more than the amount it came from, over a range of values", () => {
    // Arrange: rates and markups with awkward binary fractions, minor units
    // from 1 to a very large hold, and currencies with 0, 2 and 3 decimals.
    const fxRates = [0.0123, 1, 7.31, 89.4567, 91.123_456_78, 1234.5];
    const markups = [1.5, USAGE_MARKUP, 1.1];
    const minorUnitsList = [0, 2, 3];
    const amounts = [1, 2, 3, 7, 99, 100, 101, 12_345, 999_999, 5_000_000_001];

    for (const fxRate of fxRates) {
      for (const markup of markups) {
        for (const minorUnits of minorUnitsList) {
          for (const minorAmount of amounts) {
            // Act
            const usdCost = minorUnitsToUsd({
              minorAmount,
              fxRate,
              minorUnits,
              markup,
            });
            const charged = usdToMinorUnits({
              usdCost,
              fxRate,
              minorUnits,
              markup,
            });

            // Assert
            expect(charged).toBeLessThanOrEqual(minorAmount);
          }
        }
      }
    }
  });

  it("stays close to the exact value, not just below it", () => {
    const fxRate = 91.123_456_78;
    const minorAmount = 5_000_000;
    const exactUsd = minorAmount / 100 / fxRate / API_USAGE_MARKUP;

    const usdCost = minorUnitsToUsd({
      minorAmount,
      fxRate,
      minorUnits: 2,
      markup: API_USAGE_MARKUP,
    });

    expect(exactUsd - usdCost).toBeLessThan(1e-8);
  });
});
