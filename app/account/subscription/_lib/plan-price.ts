import { formatExactMoney } from "@/app/account/_lib/format-exact-money";
import type { MoneyDto } from "@/client/shared/api/types";
import { formatCurrency, splitMoney } from "@/lib/billing/money";

const isWhole = (amountMinor: number, minorUnits: number): boolean =>
  amountMinor % 10 ** minorUnits === 0;

/** A plan's price: «699 ₽», with both kopeck digits only when it has kopecks. */
export const formatPlanPrice = (
  { amountMinor, currencyCode }: MoneyDto,
  minorUnits: number
): string =>
  isWhole(amountMinor, minorUnits)
    ? formatCurrency(amountMinor, currencyCode, minorUnits)
    : formatExactMoney(amountMinor, currencyCode, minorUnits);

/** The same without the currency, for the first of «699 или 999 ₽». */
export const formatPlanAmount = (
  { amountMinor }: MoneyDto,
  minorUnits: number
): string => {
  const { whole, frac } = splitMoney(amountMinor, minorUnits);

  return isWhole(amountMinor, minorUnits) ? whole : `${whole},${frac}`;
};
