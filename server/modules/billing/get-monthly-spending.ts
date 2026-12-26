import { getSpendingCurrency } from "@/server/modules/billing/get-spending-currency";
import {
  type InstantRange,
  toMoscowMonth,
} from "@/server/modules/billing/moscow-month";
import { findFirstUsageDebitAt } from "@/server/modules/billing/queries/find-first-usage-debit";
import {
  type SpendingByTypeRow,
  sumSpendingByType,
} from "@/server/modules/billing/queries/sum-spending-by-type";

export type MonthlySpending = {
  currencyCode: string;
  totalMinor: number;
  /** Only the types with spend, largest first. */
  byType: SpendingByTypeRow[];
  /** The Moscow month of the earliest usage debit; null when there is none. */
  firstMonth: string | null;
};

/** What the user spent in one month, split by what it was spent on. */
export const getMonthlySpending = async ({
  userId,
  range,
}: {
  userId: string;
  range: InstantRange;
}): Promise<MonthlySpending> => {
  const [currencyCode, rows, firstDebitAt] = await Promise.all([
    getSpendingCurrency(userId),
    sumSpendingByType({ userId, range }),
    findFirstUsageDebitAt(userId),
  ]);
  const byType = rows.toSorted(
    (left, right) => right.amountMinor - left.amountMinor
  );

  return {
    currencyCode,
    totalMinor: byType.reduce((sum, row) => sum + row.amountMinor, 0),
    byType,
    firstMonth: firstDebitAt ? toMoscowMonth(firstDebitAt) : null,
  };
};
