/** Moscow is UTC+3 all year (no daylight saving since 2014). */
export const MOSCOW_OFFSET_HOURS = 3;
const MOSCOW_OFFSET_MS = MOSCOW_OFFSET_HOURS * 60 * 60 * 1000;

const MONTH_PATTERN = /^(20\d{2})-(0[1-9]|1[0-2])$/;

/** A half-open range of instants: `from` is inside, `to` is not. */
export type InstantRange = { from: Date; to: Date };

/** 00:00 Moscow time on the 1st; a month index of 12 rolls into the next year. */
const moscowMonthStart = (year: number, monthIndex: number): Date =>
  new Date(Date.UTC(year, monthIndex, 1) - MOSCOW_OFFSET_MS);

/** The `YYYY-MM` of the month `instant` falls in by Moscow time. */
export const toMoscowMonth = (instant: Date): string =>
  new Date(instant.getTime() + MOSCOW_OFFSET_MS).toISOString().slice(0, 7);

/** The range of a Moscow calendar month `YYYY-MM` (2000 to 2099); null when it is not one. */
export const parseMoscowMonth = (month: string): InstantRange | null => {
  const match = MONTH_PATTERN.exec(month);
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const monthIndex = Number(match[2]) - 1;

  return {
    from: moscowMonthStart(year, monthIndex),
    to: moscowMonthStart(year, monthIndex + 1),
  };
};

/**
 * The instant of 00:00 Moscow time on the 1st of the month that `now` falls in
 * by Moscow time. This is when a key's monthly spend starts counting.
 *
 * Shifting the clock by the offset lets the UTC calendar fields stand for the
 * Moscow ones; shifting back turns the Moscow midnight into a real instant.
 */
export const startOfMoscowMonth = (now: Date): Date => {
  const moscowClock = new Date(now.getTime() + MOSCOW_OFFSET_MS);

  return moscowMonthStart(
    moscowClock.getUTCFullYear(),
    moscowClock.getUTCMonth()
  );
};
