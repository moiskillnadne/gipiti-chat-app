import { inArray, lt } from "drizzle-orm";

import { db } from "@/server/db/connection";
import { analyticsEvent } from "@/server/db/schema";

/** Deletes at most `limit` events made before `cutoff`; answers how many. */
export const deleteAnalyticsEventsCreatedBefore = async (
  cutoff: Date,
  limit: number
): Promise<number> => {
  const batch = db
    .select({ id: analyticsEvent.id })
    .from(analyticsEvent)
    .where(lt(analyticsEvent.createdAt, cutoff))
    .limit(limit);
  const deleted = await db
    .delete(analyticsEvent)
    .where(inArray(analyticsEvent.id, batch))
    .returning({ id: analyticsEvent.id });

  return deleted.length;
};
