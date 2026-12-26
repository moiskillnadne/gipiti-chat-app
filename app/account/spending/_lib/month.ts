import { formatRuDayMonth, formatRuMonth } from "@/lib/utils/format-billing";

const MONTH_PATTERN = /^20\d{2}-(0[1-9]|1[0-2])$/;

// "YYYY-MM-DD" of the Moscow calendar day.
const MOSCOW_DAY = new Intl.DateTimeFormat("en-CA", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  timeZone: "Europe/Moscow",
});

/** `YYYY-MM-DD` of the day `date` falls on in Moscow. */
export const toMoscowDay = (date: Date): string => MOSCOW_DAY.format(date);

/** `YYYY-MM` of the month `date` falls in by Moscow time. */
export const toMoscowMonth = (date: Date): string =>
  toMoscowDay(date).slice(0, 7);

/**
 * The month of `?month=`. A missing, malformed or future value is the current
 * month.
 */
export const parseMonthParam = (
  value: string | null,
  currentMonth: string
): string =>
  value && MONTH_PATTERN.test(value) && value <= currentMonth
    ? value
    : currentMonth;

export const shiftMonth = (month: string, delta: number): string => {
  const [year, monthNumber] = month.split("-").map(Number);
  const shifted = new Date(Date.UTC(year, monthNumber - 1 + delta, 1));

  return shifted.toISOString().slice(0, 7);
};

/** Noon UTC of the 1st, which is the same day in Moscow. */
const firstDayOf = (month: string): Date =>
  new Date(`${month}-01T12:00:00.000Z`);

const yearSuffix = (month: string, currentMonth: string): string => {
  const year = month.slice(0, 4);

  return year === currentMonth.slice(0, 4) ? "" : ` ${year}`;
};

/** «декабрь», with the year when it is not the current one. */
export const formatMonthName = (month: string, currentMonth: string): string =>
  `${formatRuMonth(firstDayOf(month))}${yearSuffix(month, currentMonth)}`;

/** «Декабрь» or «Декабрь 2025». */
export const formatMonthTitle = (
  month: string,
  currentMonth: string
): string => {
  const name = formatMonthName(month, currentMonth);

  return `${name.charAt(0).toUpperCase()}${name.slice(1)}`;
};

/** «1 декабря». */
export const formatFirstOfMonth = (month: string): string =>
  formatRuDayMonth(firstDayOf(month));

/**
 * Whether there is an earlier month to go to. `firstMonth` is undefined while
 * no read has told it; a failed month must not lock the reader in then.
 */
export const hasEarlierMonth = (
  month: string,
  firstMonth: string | null | undefined,
  hasFailed: boolean
): boolean => {
  if (firstMonth === undefined) {
    return hasFailed;
  }

  return firstMonth !== null && month > firstMonth;
};
