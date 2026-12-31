/** The price rows of a landing, at the rate the home page's calculator uses. */

import { getMediaCostEstimateUsd } from "@/lib/ai/models";
import { WELCOME_GRANT_MAJOR_UNITS } from "@/lib/billing/constants";
import { majorToMinorUnits, usdToMinorUnits } from "@/lib/billing/money";
import {
  formatPriceRub,
  getCalculatorItems,
  getChargeExamplePrices,
} from "@/lib/marketing/landing-v2-prices";

import { taskPageContent } from "./page-content";
import type { TaskPriceId } from "./types";

export type TaskPriceRow = {
  id: TaskPriceId;
  label: string;
  price: string;
  /** Whether the welcome bonus alone lets this generation start. */
  isCoveredByWelcomeBonus: boolean;
};

const RUBLE_MINOR_UNITS = 2;

/**
 * The balance gate asks for the model's estimate, which has headroom over the
 * typical price shown, so the bonus is compared with that amount.
 */
const canStartClipOnWelcomeBonus = (usdRubRate: number | null): boolean => {
  const estimatedCostUsd = getMediaCostEstimateUsd("kling-4.5", {
    duration: "5",
    resolution: "480p",
  });
  if (usdRubRate === null || estimatedCostUsd === undefined) {
    return false;
  }

  return (
    usdToMinorUnits({
      usdCost: estimatedCostUsd,
      fxRate: usdRubRate,
      minorUnits: RUBLE_MINOR_UNITS,
    }) <= majorToMinorUnits(WELCOME_GRANT_MAJOR_UNITS, RUBLE_MINOR_UNITS)
  );
};

export const getTaskPriceRows = (
  ids: readonly TaskPriceId[],
  usdRubRate: number | null
): TaskPriceRow[] => {
  const [, gptImage, clip] = getCalculatorItems(usdRubRate);
  const pricesRub: Record<TaskPriceId, number> = {
    "nano-banana": getChargeExamplePrices(usdRubRate).image,
    "gpt-image": gptImage.priceRub,
    "kling-clip": clip.priceRub,
  };

  return ids.map((id) => ({
    id,
    label: taskPageContent.priceLabels[id],
    price: `около ${formatPriceRub(pricesRub[id])}`,
    isCoveredByWelcomeBonus:
      id === "kling-clip" && canStartClipOnWelcomeBonus(usdRubRate),
  }));
};

/** What to say under the rows of a page that prices a clip. */
export const getTaskPriceNotes = (rows: readonly TaskPriceRow[]): string[] => {
  const clip = rows.find((row) => row.id === "kling-clip");
  if (!clip) {
    return rows.length > 0 ? [taskPageContent.priceNote] : [];
  }

  return [
    taskPageContent.priceNote,
    ...(clip.isCoveredByWelcomeBonus ? [taskPageContent.welcomeClipNote] : []),
    taskPageContent.balanceNote,
  ];
};
