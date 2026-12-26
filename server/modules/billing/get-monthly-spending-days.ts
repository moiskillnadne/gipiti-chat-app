import { getSpendingCurrency } from "@/server/modules/billing/get-spending-currency";
import type { InstantRange } from "@/server/modules/billing/moscow-month";
import {
  listSpendingDayItems,
  type SpendingDayItemRow,
} from "@/server/modules/billing/queries/list-spending-day-items";

export const MAX_SPENDING_DAY_ITEMS = 1000;

export type SpendingDayItem = Omit<SpendingDayItemRow, "date">;

export type SpendingDay = { date: string; items: SpendingDayItem[] };

export type MonthlySpendingDays = {
  currencyCode: string;
  /** Newest day first. */
  days: SpendingDay[];
  /** Older items of the month were left out. */
  isTruncated: boolean;
};

/** The rows arrive ordered, so each day is one run of them. */
const groupByDay = (rows: SpendingDayItemRow[]): SpendingDay[] => {
  const days: SpendingDay[] = [];
  for (const { date, ...item } of rows) {
    let day = days.at(-1);
    if (day?.date !== date) {
      day = { date, items: [] };
      days.push(day);
    }
    day.items.push(item);
  }

  return days;
};

/** What the user spent in one month, day by day, per chat and API key. */
export const getMonthlySpendingDays = async ({
  userId,
  range,
}: {
  userId: string;
  range: InstantRange;
}): Promise<MonthlySpendingDays> => {
  const [currencyCode, rows] = await Promise.all([
    getSpendingCurrency(userId),
    // One more than the cap tells whether anything was left out.
    listSpendingDayItems({ userId, range, limit: MAX_SPENDING_DAY_ITEMS + 1 }),
  ]);

  return {
    currencyCode,
    days: groupByDay(rows.slice(0, MAX_SPENDING_DAY_ITEMS)),
    isTruncated: rows.length > MAX_SPENDING_DAY_ITEMS,
  };
};
