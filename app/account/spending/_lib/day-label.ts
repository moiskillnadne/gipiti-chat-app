import { formatRuDate, formatRuDayMonth } from "@/lib/utils/format-billing";
import { toMoscowDay } from "./month";

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** «Сегодня», «Вчера», «22 декабря», with the year when it is another one. */
export const formatDayLabel = (
  day: string,
  now: Date,
  labels: { today: string; yesterday: string }
): string => {
  const today = toMoscowDay(now);

  if (day === today) {
    return labels.today;
  }
  if (day === toMoscowDay(new Date(now.getTime() - MS_PER_DAY))) {
    return labels.yesterday;
  }
  const date = new Date(`${day}T12:00:00.000Z`);

  return day.slice(0, 4) === today.slice(0, 4)
    ? formatRuDayMonth(date)
    : formatRuDate(date);
};
