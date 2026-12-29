import { describe, expect, it } from "vitest";
import {
  formatPriceRub,
  getCalculatorItems,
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

  it("falls back to the rounded prices without a usable rate", () => {
    expect(pricesAt(null)).toEqual([6.5, 10, 41]);
    expect(pricesAt(0)).toEqual([6.5, 10, 41]);
    expect(pricesAt(Number.NaN)).toEqual([6.5, 10, 41]);
  });

  it("rounds to half a ruble below ten and to a ruble above", () => {
    expect(roundPriceRub(6.3)).toBe(6.5);
    expect(roundPriceRub(10.4)).toBe(10);
    expect(roundPriceRub(0.1)).toBe(0.5);
  });

  it("counts what is left of the budget, or what is missing", () => {
    const items = getCalculatorItems(null);

    expect(getRemainingRub(999, items, [60, 20, 9])).toBe(40);
    expect(getRemainingRub(999, items, [150, 100, 24])).toBe(-1960);
  });

  it("writes a price the Russian way", () => {
    expect(formatPriceRub(6.5)).toBe("6,5\u00a0₽");
  });
});
