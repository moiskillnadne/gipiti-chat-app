/**
 * Prices of the home page calculator: a typical provider cost per item turned
 * into rubles the same way a request is charged (cost × rate × markup).
 */

import { USAGE_MARKUP } from "@/lib/billing/constants";

export type CalculatorItemId = "text" | "image" | "video";

type CalculatorItemSpec = {
  id: CalculatorItemId;
  label: string;
  detail: string;
  /** Typical provider cost of one item, in USD. */
  usdCost: number;
  /** Shown when no exchange rate can be read. */
  fallbackPriceRub: number;
  max: number;
  step: number;
  initialCount: number;
};

export type CalculatorItem = Omit<
  CalculatorItemSpec,
  "usdCost" | "fallbackPriceRub"
> & { priceRub: number };

const CALCULATOR_ITEM_SPECS: readonly CalculatorItemSpec[] = [
  {
    id: "text",
    label: "Ответы",
    detail: "Claude Sonnet",
    usdCost: 0.047,
    fallbackPriceRub: 6.5,
    max: 150,
    step: 5,
    initialCount: 60,
  },
  {
    id: "image",
    label: "Картинки",
    detail: "GPT Image 2.6",
    usdCost: 0.064,
    fallbackPriceRub: 10,
    max: 100,
    step: 5,
    initialCount: 20,
  },
  {
    id: "video",
    label: "Ролики",
    detail: "Kling 4.5, 5 секунд, 480p",
    usdCost: 0.33,
    fallbackPriceRub: 41,
    max: 24,
    step: 1,
    initialCount: 9,
  },
];

/** Below this a price is rounded to half a ruble, above it to a whole one. */
const HALF_RUBLE_LIMIT = 10;

export const roundPriceRub = (priceRub: number): number =>
  priceRub < HALF_RUBLE_LIMIT
    ? Math.max(0.5, Math.round(priceRub * 2) / 2)
    : Math.round(priceRub);

/** The calculator's rows at `usdRubRate`, or at the fallback prices without one. */
export const getCalculatorItems = (
  usdRubRate: number | null
): CalculatorItem[] => {
  const hasRate =
    usdRubRate !== null && Number.isFinite(usdRubRate) && usdRubRate > 0;

  return CALCULATOR_ITEM_SPECS.map(
    ({ usdCost, fallbackPriceRub, ...item }) => ({
      ...item,
      priceRub: hasRate
        ? roundPriceRub(usdCost * USAGE_MARKUP * usdRubRate)
        : fallbackPriceRub,
    })
  );
};

/** What is left of `budgetRub`, in whole rubles; negative when it is not enough. */
export const getRemainingRub = (
  budgetRub: number,
  items: readonly CalculatorItem[],
  counts: readonly number[]
): number =>
  Math.round(
    budgetRub -
      items.reduce(
        (sum, item, index) => sum + item.priceRub * (counts[index] ?? 0),
        0
      )
  );

/** «6,5 ₽» */
export const formatPriceRub = (priceRub: number): string =>
  `${String(priceRub).replace(".", ",")}\u00a0₽`;
