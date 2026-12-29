import { ANALYTICS_RETENTION_MONTHS } from "@/server/modules/analytics/journal-config";
import { deleteAnalyticsEventsCreatedBefore } from "@/server/modules/analytics/queries/delete-old-analytics-events";

const BATCH_SIZE = 5000;
const TIME_BUDGET_MS = 10_000;

type CleanupOptions = {
  batchSize?: number;
  timeBudgetMs?: number;
};

/**
 * Deletes analytics events past the retention period, batch by batch, until
 * none are left or the time budget is spent; the next run takes the rest.
 */
export const cleanupAnalyticsEvents = async (
  now: Date,
  { batchSize = BATCH_SIZE, timeBudgetMs = TIME_BUDGET_MS }: CleanupOptions = {}
): Promise<number> => {
  const cutoff = new Date(now);
  cutoff.setUTCMonth(cutoff.getUTCMonth() - ANALYTICS_RETENTION_MONTHS);
  const deadline = Date.now() + timeBudgetMs;
  let deletedCount = 0;

  while (true) {
    const batchCount = await deleteAnalyticsEventsCreatedBefore(
      cutoff,
      batchSize
    );
    deletedCount += batchCount;

    if (batchCount < batchSize || Date.now() >= deadline) {
      return deletedCount;
    }
  }
};
