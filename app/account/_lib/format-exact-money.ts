import { currencySymbol, splitMoney } from "@/lib/billing/money";

/** An amount with both kopeck digits, as the big figure shows it. */
export const formatExactMoney = (
  amountMinor: number,
  currencyCode: string,
  minorUnits: number
): string => {
  const { sign, whole, frac } = splitMoney(amountMinor, minorUnits);
  const fraction = frac ? `,${frac}` : "";

  return `${sign}${whole}${fraction} ${currencySymbol(currencyCode)}`;
};
