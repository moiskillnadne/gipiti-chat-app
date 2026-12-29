import { scheduleOpsAlert } from "@/server/modules/alerts/send-ops-alert";
import { ANALYTICS_DAILY_ALERT_THRESHOLD } from "@/server/modules/analytics/journal-config";
import { countAnalyticsEventsSince } from "@/server/modules/analytics/queries/count-analytics-events";

const MS_PER_DAY = 86_400_000;

/**
 * Counts the events of the last 24 hours and raises an ops alert above the
 * threshold: the journal takes anonymous requests, so a flood is possible.
 */
export const checkAnalyticsVolume = async (now: Date): Promise<number> => {
  const total = await countAnalyticsEventsSince(
    new Date(now.getTime() - MS_PER_DAY)
  );

  if (total > ANALYTICS_DAILY_ALERT_THRESHOLD) {
    scheduleOpsAlert({
      key: "analytics-volume",
      dedupeId: now.toISOString().slice(0, 10),
      title: "Слишком много событий аналитики",
      message:
        "За сутки записано больше событий, чем даёт обычный трафик сайта. Возможно, кто-то заваливает /api/v1/journal: проверьте таблицу AnalyticsEvent.",
      details: { total, threshold: ANALYTICS_DAILY_ALERT_THRESHOLD },
    });
  }

  return total;
};
