import type { TranslateFn } from "@/lib/i18n/translate";

const MS_IN_MINUTE = 60_000;
const MINUTES_IN_HOUR = 60;
const SHORT_MONTH_LENGTH = 3;

const longDayMonth = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric",
  month: "long",
});

const isSameDay = (first: Date, second: Date): boolean =>
  first.getFullYear() === second.getFullYear() &&
  first.getMonth() === second.getMonth() &&
  first.getDate() === second.getDate();

const isDayBefore = (date: Date, now: Date): boolean =>
  isSameDay(
    date,
    new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
  );

/** "22 дек": the genitive month cut to three letters ("мая" stays "мая"). */
const formatShortDay = (date: Date): string => {
  const parts = longDayMonth.formatToParts(date);
  const day = parts.find((part) => part.type === "day")?.value ?? "";
  const month = parts.find((part) => part.type === "month")?.value ?? "";

  return `${day} ${month.slice(0, SHORT_MONTH_LENGTH)}`;
};

const withYear = (text: string, date: Date, now: Date): string =>
  date.getFullYear() === now.getFullYear()
    ? text
    : `${text} ${date.getFullYear()}`;

/** The date of a list row, in the visitor's time: "12 мин", "вчера", "22 дек". */
export const formatShortRelativeDate = (
  isoDate: string,
  now: Date,
  t: TranslateFn
): string => {
  const date = new Date(isoDate);
  const minutes = Math.floor((now.getTime() - date.getTime()) / MS_IN_MINUTE);

  if (minutes < 1) {
    return t("justNow");
  }
  if (minutes < MINUTES_IN_HOUR) {
    return t("minutesAgo", { count: minutes });
  }
  if (isSameDay(date, now)) {
    return t("hoursAgo", { count: Math.floor(minutes / MINUTES_IN_HOUR) });
  }
  if (isDayBefore(date, now)) {
    return t("yesterday");
  }

  return withYear(formatShortDay(date), date, now);
};

/** The date of a found chat, with the month in full: "17 декабря". */
export const formatLongRelativeDate = (
  isoDate: string,
  now: Date,
  t: TranslateFn
): string => {
  const date = new Date(isoDate);

  if (isSameDay(date, now)) {
    return formatShortRelativeDate(isoDate, now, t);
  }
  if (isDayBefore(date, now)) {
    return t("yesterday");
  }

  return withYear(longDayMonth.format(date), date, now);
};
