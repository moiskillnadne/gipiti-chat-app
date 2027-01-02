const TIME_ZONE = "Europe/Moscow";

const dayMonth = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric",
  month: "long",
  timeZone: TIME_ZONE,
});

const year = new Intl.DateTimeFormat("ru-RU", {
  year: "numeric",
  timeZone: TIME_ZONE,
});

/** "9 января" in Moscow time, with the year when it is not this one. */
export const formatChatDate = (isoDate: string, now: Date): string | null => {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  const words = dayMonth.format(date).split(" ");
  if (year.format(date) !== year.format(now)) {
    words.push(year.format(date));
  }

  return words.join("\u00a0");
};
