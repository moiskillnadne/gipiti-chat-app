import { and, eq, gt, inArray, isNotNull, sql } from "drizzle-orm";

import type { DatabaseExecutor } from "@/server/db/connection";
import { paymentIntent } from "@/server/db/schema";

/**
 * Expires the intents that could still be paid (a `failed` one is payable
 * until it expires), and drops the payer's address and browser from all of
 * them. `updatedAt` of a succeeded intent stays: referrals read it.
 */
export const closeIntentsOfDeletedAccount = async (
  { userId, now }: { userId: string; now: Date },
  executor: DatabaseExecutor
): Promise<void> => {
  await executor
    .update(paymentIntent)
    .set({ status: "expired", updatedAt: now })
    .where(
      and(
        eq(paymentIntent.userId, userId),
        inArray(paymentIntent.status, ["pending", "processing", "failed"]),
        gt(paymentIntent.expiresAt, now)
      )
    );
  await executor
    .update(paymentIntent)
    .set({
      metadata: sql`${paymentIntent.metadata} - 'clientIp' - 'userAgent'`,
    })
    .where(
      and(eq(paymentIntent.userId, userId), isNotNull(paymentIntent.metadata))
    );
};
