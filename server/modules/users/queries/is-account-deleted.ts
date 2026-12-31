import { eq } from "drizzle-orm";

import type { DatabaseExecutor } from "@/server/db/connection";
import { user } from "@/server/db/schema";

/**
 * Whether the account was deleted (`User.deleted_at`). Money that arrives for
 * it is not put on the balance. A caller that acts on the answer holds a lock
 * the deletion takes too, and passes its transaction.
 */
export const isAccountDeleted = async (
  userId: string,
  executor: DatabaseExecutor
): Promise<boolean> => {
  const [account] = await executor
    .select({ deletedAt: user.deletedAt })
    .from(user)
    .where(eq(user.id, userId))
    .limit(1);

  return Boolean(account?.deletedAt);
};
