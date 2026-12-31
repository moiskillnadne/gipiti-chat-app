/** The price rows of a landing, at the rate the home page's calculator uses. */

import { WELCOME_GRANT_MAJOR_UNITS } from "@/lib/billing/constants";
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
  priceRub: number;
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
    priceRub: pricesRub[id],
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
    ...(clip.priceRub <= WELCOME_GRANT_MAJOR_UNITS
      ? [taskPageContent.welcomeClipNote]
      : []),
    taskPageContent.balanceNote,
  ];
};
