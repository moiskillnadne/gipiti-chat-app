import { count, gte } from "drizzle-orm";

import { db } from "@/server/db/connection";
import { analyticsEvent } from "@/server/db/schema";

export const countAnalyticsEventsSince = async (
  since: Date
): Promise<number> => {
  const [row] = await db
    .select({ total: count() })
    .from(analyticsEvent)
    .where(gte(analyticsEvent.createdAt, since));

  return row?.total ?? 0;
};
