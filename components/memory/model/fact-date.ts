const TIME_ZONE = "Europe/Moscow";

const dayMonth = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric",
  month: "long",
  timeZone: TIME_ZONE,
});

const fullDay = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric",
  month: "numeric",
  year: "numeric",
  timeZone: TIME_ZONE,
});

const year = new Intl.DateTimeFormat("ru-RU", {
  year: "numeric",
  timeZone: TIME_ZONE,
});

/**
 * "12 декабря" (with a non-breaking space) in Moscow time, with the year when
 * it is not this one; `today` for today. `now` comes from the server, so that
 * both renders say the same.
 */
export const formatFactDate = (
  isoDate: string,
  now: Date,
  today: string
): string => {
  const date = new Date(isoDate);
  if (fullDay.format(date) === fullDay.format(now)) {
    return today;
  }
  const text = dayMonth.format(date).replace(" ", "\u00a0");

  return year.format(date) === year.format(now)
    ? text
    : `${text}\u00a0${year.format(date)}`;
};
