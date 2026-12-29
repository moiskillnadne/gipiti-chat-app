import { db } from "@/server/db/connection";
import { analyticsEvent } from "@/server/db/schema";

export type NewAnalyticsEvent = typeof analyticsEvent.$inferInsert;

/** A row whose id is already stored (a resent beacon) is skipped. */
export const insertAnalyticsEvents = async (
  rows: NewAnalyticsEvent[]
): Promise<void> => {
  await db.insert(analyticsEvent).values(rows).onConflictDoNothing();
};
