import type { MoneyDto } from "@/client/shared/api/types";
import { formatCurrency } from "@/lib/billing/money";

/** Shown where a price or an amount is not known. */
export const MISSING_AMOUNT_TEXT = "—";

/** An amount from the API as the pages show it, e.g. "1 999 ₽". */
export const formatMoney = (money: MoneyDto, minorUnits: number): string =>
  formatCurrency(money.amountMinor, money.currencyCode, minorUnits);

/** Like `formatMoney`, with a dash for an amount that is not there. */
export const formatMoneyOrDash = (
  money: MoneyDto | null,
  minorUnits: number
): string =>
  money === null ? MISSING_AMOUNT_TEXT : formatMoney(money, minorUnits);
