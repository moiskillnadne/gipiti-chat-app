import { and, asc, eq, gt, isNotNull } from "drizzle-orm";

import type { DatabaseExecutor } from "@/server/db/connection";
import { paymentIntent } from "@/server/db/schema";

const MAX_ROWS = 200;

/**
 * When the user's intents that carry an idempotency key were made after
 * `since`, oldest first. Intents of the legacy routes and of the webhook
 * (renewals) have no key and are not listed. The caller holds the user's
 * lock, so the list cannot grow while it is read.
 */
export const listKeyedIntentTimes = async (
  { userId, since }: { userId: string; since: Date },
  executor: DatabaseExecutor
): Promise<Date[]> => {
  const rows = await executor
    .select({ createdAt: paymentIntent.createdAt })
    .from(paymentIntent)
    .where(
      and(
        eq(paymentIntent.userId, userId),
        isNotNull(paymentIntent.idempotencyKey),
        gt(paymentIntent.createdAt, since)
      )
    )
    .orderBy(asc(paymentIntent.createdAt))
    .limit(MAX_ROWS);

  return rows.map((row) => row.createdAt);
};
