import { and, eq, sql } from "drizzle-orm";

import type { DatabaseExecutor } from "@/server/db/connection";
import { transaction } from "@/server/db/schema";

/** What was returned to the card for one payment, in minor units. */
export const sumIntentRefunds = async (
  { userId, paymentIntentId }: { userId: string; paymentIntentId: string },
  executor: DatabaseExecutor
): Promise<number> => {
  const [row] = await executor
    .select({
      total: sql<string>`coalesce(sum((${transaction.metadata}->>'refundedAmount')::bigint), 0)`,
    })
    .from(transaction)
    .where(
      and(
        eq(transaction.userId, userId),
        eq(transaction.type, "refund"),
        sql`${transaction.metadata}->>'paymentIntentId' = ${paymentIntentId}`
      )
    );

  return Number(row?.total ?? 0);
};
