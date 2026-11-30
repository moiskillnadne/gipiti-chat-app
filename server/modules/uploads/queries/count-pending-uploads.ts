import { and, count, eq, gt } from "drizzle-orm";

import { type DatabaseExecutor, db } from "@/server/db/connection";
import { upload } from "@/server/db/schema";

/**
 * How many uploads of the user are waiting for their bytes. Only rows made
 * after `since` count: an older `pending` row can no longer be completed, so
 * it must not keep the user from starting a new upload until the cron
 * removes it.
 */
export const countPendingUploadsOfUser = async (
  { userId, since }: { userId: string; since: Date },
  executor: DatabaseExecutor = db
): Promise<number> => {
  const [row] = await executor
    .select({ total: count() })
    .from(upload)
    .where(
      and(
        eq(upload.userId, userId),
        eq(upload.status, "pending"),
        gt(upload.createdAt, since)
      )
    );

  return row?.total ?? 0;
};
