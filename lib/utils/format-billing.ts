// Every formatter is pinned to Moscow: the pages render on the server (UTC on
// Vercel), so an unpinned one would show the RU audience a time 3 hours off,
// and a date a day early for anything after 21:00 UTC.
const TIME_ZONE = "Europe/Moscow";

const RU_DATE_SAME_MONTH = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric",
  timeZone: TIME_ZONE,
});

const RU_DATE_FULL = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: TIME_ZONE,
});

const RU_DATE_DAY_MONTH = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric",
  month: "long",
  timeZone: TIME_ZONE,
});

const RU_TIME_HM = new Intl.DateTimeFormat("ru-RU", {
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
  timeZone: TIME_ZONE,
});

// "YYYY-MM-DD" of the Moscow calendar day.
const MOSCOW_DAY_KEY = new Intl.DateTimeFormat("en-CA", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  timeZone: TIME_ZONE,
});

export function formatBillingCycle(start: Date, end: Date): string {
  const startDay = MOSCOW_DAY_KEY.format(start);
  const endDay = MOSCOW_DAY_KEY.format(end);
  const sameYear = startDay.slice(0, 4) === endDay.slice(0, 4);
  const sameMonth = startDay.slice(0, 7) === endDay.slice(0, 7);

  if (sameMonth) {
    const startOfCycle = RU_DATE_SAME_MONTH.format(start);
    const endFull = RU_DATE_FULL.format(end);
    return `${startOfCycle} — ${endFull}`;
  }

  if (sameYear) {
    const startDayMonth = RU_DATE_DAY_MONTH.format(start);
    const endFull = RU_DATE_FULL.format(end);
    return `${startDayMonth} — ${endFull}`;
  }

  return `${RU_DATE_FULL.format(start)} — ${RU_DATE_FULL.format(end)}`;
}

export function formatRuDate(date: Date): string {
  return RU_DATE_FULL.format(date);
}

const RU_DATE_TIME_FULL = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric",
  month: "long",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
  timeZone: TIME_ZONE,
});

/** Full date with time in Moscow time, e.g. "12 июня 2026 г., 14:30 МСК". */
export function formatRuDateTime(date: Date): string {
  return `${RU_DATE_TIME_FULL.format(date)} МСК`;
}

/** Time of day in Moscow, e.g. "14:30 МСК". */
export function formatRuTime(date: Date): string {
  return `${RU_TIME_HM.format(date)} МСК`;
}

export function formatRuDayMonth(date: Date): string {
  return RU_DATE_DAY_MONTH.format(date);
}

const RU_MONTH_STANDALONE = new Intl.DateTimeFormat("ru-RU", {
  month: "long",
  timeZone: TIME_ZONE,
});

/** Standalone lowercase month name, e.g. "май". */
export function formatRuMonth(date: Date): string {
  return RU_MONTH_STANDALONE.format(date);
}

export type RuPluralForms = readonly [string, string, string];

export function pluralRu(n: number, forms: RuPluralForms): string {
  const absN = Math.abs(n);
  const mod10 = absN % 10;
  const mod100 = absN % 100;

  if (mod10 === 1 && mod100 !== 11) {
    return forms[0];
  }
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
    return forms[1];
  }
  return forms[2];
}
