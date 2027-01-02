import {
  TIPS_HOUR,
  TIPS_RETRY_END_HOUR,
} from "@/server/modules/lifecycle-emails/config";

// Moscow has no daylight saving time, so its offset is fixed.
const MOSCOW_OFFSET_MS = 3 * 60 * 60 * 1000;
export const DAY_MS = 24 * 60 * 60 * 1000;

/** The Moscow calendar day as a number: gaps between letters are counted in it. */
export const moscowDay = (date: Date): number =>
  Math.floor((date.getTime() + MOSCOW_OFFSET_MS) / DAY_MS);

/** Moscow calendar days from `date` to `now`. */
export const moscowDaysSince = (date: Date, now: Date): number =>
  moscowDay(now) - moscowDay(date);

export const moscowHour = (date: Date): number =>
  new Date(date.getTime() + MOSCOW_OFFSET_MS).getUTCHours();

export const startOfMoscowDay = (date: Date): Date =>
  new Date(moscowDay(date) * DAY_MS - MOSCOW_OFFSET_MS);

export const startOfUtcDay = (date: Date): Date =>
  new Date(Math.floor(date.getTime() / DAY_MS) * DAY_MS);

export const isTipsHour = (now: Date): boolean => moscowHour(now) === TIPS_HOUR;

/** Whether an unfinished letter 2-5 may be tried again now. */
export const isTipRetryTime = (lastTriedAt: Date, now: Date): boolean =>
  isTipsHour(now) ||
  (moscowDaysSince(lastTriedAt, now) === 0 &&
    moscowHour(now) > TIPS_HOUR &&
    moscowHour(now) < TIPS_RETRY_END_HOUR);
