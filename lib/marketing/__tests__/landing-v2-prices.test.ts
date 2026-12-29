import { describe, expect, it } from "vitest";
import {
  formatPriceRub,
  getCalculatorItems,
  getChargeExamplePrices,
  getRemainingRub,
  roundPriceRub,
} from "../landing-v2-prices";

const pricesAt = (usdRubRate: number | null): number[] =>
  getCalculatorItems(usdRubRate).map((item) => item.priceRub);

describe("landing calculator prices", () => {
  it("prices each item as cost × rate × markup", () => {
    expect(pricesAt(82)).toEqual([6, 8, 41]);
    expect(pricesAt(100)).toEqual([7, 9.5, 50]);
  });

  it("falls back to the prices at a rate of 82 without a usable rate", () => {
    expect(pricesAt(null)).toEqual(pricesAt(82));
    expect(pricesAt(0)).toEqual([6, 8, 41]);
    expect(pricesAt(Number.NaN)).toEqual([6, 8, 41]);
  });

  it("prices the charge examples the same way", () => {
    expect(getChargeExamplePrices(null)).toEqual({
      text: 6,
      image: 7,
      video: 41,
    });
    expect(getChargeExamplePrices(100)).toEqual({
      text: 7,
      image: 8.5,
      video: 50,
    });
  });

  it("rounds to half a ruble below ten and to a ruble above", () => {
    expect(roundPriceRub(6.3)).toBe(6.5);
    expect(roundPriceRub(10.4)).toBe(10);
    expect(roundPriceRub(0.1)).toBe(0.5);
  });

  it("opens on counts the subscription pays for, up to a rate of 100", () => {
    for (const [usdRubRate, left] of [
      [null, 162],
      [100, 4],
    ] as const) {
      const items = getCalculatorItems(usdRubRate);
      const counts = items.map((item) => item.initialCount);

      expect(getRemainingRub(999, items, counts)).toBe(left);
    }
  });

  it("says how much is missing as a negative remainder", () => {
    const items = getCalculatorItems(null);

    expect(getRemainingRub(999, items, [150, 100, 24])).toBe(-1685);
  });

  it("writes a price the Russian way", () => {
    expect(formatPriceRub(6.5)).toBe("6,5\u00a0₽");
  });
});
