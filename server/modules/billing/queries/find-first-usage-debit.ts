import { and, asc, eq, lt } from "drizzle-orm";

import { type DatabaseExecutor, db } from "@/server/db/connection";
import { transaction } from "@/server/db/schema";

/** When the user's earliest usage debit was made; null when there is none. */
export const findFirstUsageDebitAt = async (
  userId: string,
  executor: DatabaseExecutor = db
): Promise<Date | null> => {
  const [row] = await executor
    .select({ createdAt: transaction.createdAt })
    .from(transaction)
    .where(
      and(
        eq(transaction.userId, userId),
        eq(transaction.type, "usage_debit"),
        lt(transaction.amount, 0)
      )
    )
    .orderBy(asc(transaction.createdAt))
    .limit(1);

  return row?.createdAt ?? null;
};
