"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { parseMonthParam, shiftMonth, toMoscowMonth } from "../_lib/month";

const MONTH_PARAM = "month";

/**
 * The month shown, kept in `?month=` of the page it is on, so that back, reload
 * and a shared link work. `pushState` changes the URL without reading the page
 * from the server again.
 */
export const useSpendingMonth = (): {
  month: string;
  currentMonth: string;
  shift: (delta: number) => void;
} => {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const currentMonth = toMoscowMonth(new Date());
  const month = parseMonthParam(searchParams.get(MONTH_PARAM), currentMonth);

  const shift = (delta: number): void => {
    const nextMonth = shiftMonth(month, delta);
    const query =
      nextMonth === currentMonth ? "" : `?${MONTH_PARAM}=${nextMonth}`;
    window.history.pushState(null, "", `${pathname}${query}`);
  };

  return { month, currentMonth, shift };
};
