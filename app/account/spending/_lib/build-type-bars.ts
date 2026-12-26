import type { SpendingDto } from "@/client/shared/api/types";
import type { TranslateFn } from "@/lib/i18n/translate";
import { formatExactMoney } from "../../_lib/format-exact-money";

const KNOWN_TYPES: ReadonlySet<string> = new Set([
  "text",
  "image",
  "video",
  "search",
  "api",
]);

export type TypeBar = {
  type: string;
  label: string;
  amountText: string;
  /** Of the largest type, 0 to 100. */
  widthPercent: number;
};

/** The bars of a month, in the order the API gives. */
export const buildTypeBars = (
  byType: SpendingDto["byType"],
  minorUnits: number,
  t: TranslateFn
): TypeBar[] => {
  const largest = Math.max(...byType.map((row) => row.amount.amountMinor), 0);

  return byType.map(({ type, amount }) => ({
    type,
    label: t(`types.${KNOWN_TYPES.has(type) ? type : "other"}`),
    amountText: formatExactMoney(
      amount.amountMinor,
      amount.currencyCode,
      minorUnits
    ),
    widthPercent: largest > 0 ? (amount.amountMinor / largest) * 100 : 0,
  }));
};
