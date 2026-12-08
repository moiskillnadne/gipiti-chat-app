const MOSCOW_TIME_ZONE = "Europe/Moscow";
// Moscow has no daylight saving time: its offset is always UTC+3.
const MOSCOW_OFFSET_MS = 3 * 60 * 60 * 1000;
const MS_PER_MINUTE = 60 * 1000;
const MS_PER_HOUR = 60 * MS_PER_MINUTE;
const MS_PER_DAY = 24 * MS_PER_HOUR;
const JUST_NOW_MINUTES = 1;
const MINUTES_PER_HOUR = 60;
const HOURS_PER_DAY = 24;

// Every formatter is pinned to Moscow: the page renders on the server (UTC) and
// again in the browser, and the two must print the same text.
const DAY_MONTH_SHORT = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric",
  month: "short",
  timeZone: MOSCOW_TIME_ZONE,
});
const DAY_MONTH_LONG = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric",
  month: "long",
  timeZone: MOSCOW_TIME_ZONE,
});
const DATE_FULL = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: MOSCOW_TIME_ZONE,
});
const MONTH_NAME = new Intl.DateTimeFormat("ru-RU", {
  month: "long",
  timeZone: MOSCOW_TIME_ZONE,
});
const TIME_OF_DAY = new Intl.DateTimeFormat("ru-RU", {
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
  timeZone: MOSCOW_TIME_ZONE,
});

/** "2 дек": for a line of a list. */
export const formatDayMonthShort = (iso: string): string =>
  DAY_MONTH_SHORT.format(new Date(iso)).replace(".", "");

/** "2 декабря 2026 г.": for a dialog. */
export const formatDateFull = (iso: string): string =>
  DATE_FULL.format(new Date(iso));

/** "декабрь": the calendar month a spend is counted in. */
export const formatMonthName = (now: Date): string => MONTH_NAME.format(now);

/** The first day of the next month in Moscow, as "1 января". */
export const formatNextMonthStart = (now: Date): string => {
  const moscowNow = new Date(now.getTime() + MOSCOW_OFFSET_MS);
  const firstOfNextMonth = Date.UTC(
    moscowNow.getUTCFullYear(),
    moscowNow.getUTCMonth() + 1,
    1
  );

  return DAY_MONTH_LONG.format(new Date(firstOfNextMonth - MOSCOW_OFFSET_MS));
};

/** What to say about when a key was last used; the component picks the text. */
export type LastUsed =
  | { kind: "never" }
  | { kind: "justNow" }
  | { kind: "minutesAgo"; count: number }
  | { kind: "hoursAgo"; count: number }
  | { kind: "yesterday"; time: string }
  | { kind: "date"; date: string };

const moscowDayNumber = (timestamp: number): number =>
  Math.floor((timestamp + MOSCOW_OFFSET_MS) / MS_PER_DAY);

export const describeLastUsed = (
  lastUsedAtIso: string | null,
  now: Date
): LastUsed => {
  if (lastUsedAtIso === null) {
    return { kind: "never" };
  }
  const lastUsed = new Date(lastUsedAtIso);
  const elapsedMs = now.getTime() - lastUsed.getTime();

  // A clock a little behind the server's still reads as "just now".
  if (elapsedMs < JUST_NOW_MINUTES * MS_PER_MINUTE) {
    return { kind: "justNow" };
  }
  const minutes = Math.floor(elapsedMs / MS_PER_MINUTE);
  if (minutes < MINUTES_PER_HOUR) {
    return { kind: "minutesAgo", count: minutes };
  }
  const hours = Math.floor(elapsedMs / MS_PER_HOUR);
  if (
    hours < HOURS_PER_DAY &&
    moscowDayNumber(now.getTime()) === moscowDayNumber(lastUsed.getTime())
  ) {
    return { kind: "hoursAgo", count: hours };
  }
  const dayDifference =
    moscowDayNumber(now.getTime()) - moscowDayNumber(lastUsed.getTime());
  if (dayDifference === 1) {
    return { kind: "yesterday", time: TIME_OF_DAY.format(lastUsed) };
  }

  return { kind: "date", date: formatDayMonthShort(lastUsedAtIso) };
};
