/** Moscow is UTC+3 all year (no daylight saving since 2014). */
const MOSCOW_OFFSET_MS = 3 * 60 * 60 * 1000;

/**
 * The instant of 00:00 Moscow time on the 1st of the month that `now` falls in
 * by Moscow time. This is when a key's monthly spend starts counting.
 *
 * Shifting the clock by the offset lets the UTC calendar fields stand for the
 * Moscow ones; shifting back turns the Moscow midnight into a real instant.
 */
export const startOfMoscowMonth = (now: Date): Date => {
  const moscowClock = new Date(now.getTime() + MOSCOW_OFFSET_MS);
  const moscowMonthStartMs = Date.UTC(
    moscowClock.getUTCFullYear(),
    moscowClock.getUTCMonth(),
    1
  );
  return new Date(moscowMonthStartMs - MOSCOW_OFFSET_MS);
};
