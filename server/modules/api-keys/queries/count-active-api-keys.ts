import { and, count, eq, gt, isNull, or } from "drizzle-orm";

import { type DatabaseExecutor, db } from "@/server/db/connection";
import { apiKey } from "@/server/db/schema";

/** Keys of the user that are not revoked and not expired at `now`. */
export const countActiveApiKeysOfUser = async (
  { userId, now }: { userId: string; now: Date },
  executor: DatabaseExecutor = db
): Promise<number> => {
  const [row] = await executor
    .select({ total: count() })
    .from(apiKey)
    .where(
      and(
        eq(apiKey.userId, userId),
        isNull(apiKey.revokedAt),
        or(isNull(apiKey.expiresAt), gt(apiKey.expiresAt, now))
      )
    );

  return row?.total ?? 0;
};
