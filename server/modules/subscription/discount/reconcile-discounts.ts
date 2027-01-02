import { and, asc, eq, lt, ne } from "drizzle-orm";
import { db } from "@/server/db/connection";
import {
  type SubscriptionDiscount,
  subscriptionDiscount,
  userSubscription,
} from "@/server/db/schema";
import { CLOUDPAYMENTS_TIMEOUT_MS } from "@/server/integrations/cloudpayments/cloudpayments";

import {
  PENDING_MIN_AGE_MS,
  reconcileDiscount,
  type UnfinishedDiscount,
} from "./reconcile-discount";
import { underUserLock } from "./under-user-lock";

const LOG_PREFIX = "[Cron:SubscriptionDiscounts]";

/** For all the provider calls of one run; well inside the route's `maxDuration`. */
export const DISCOUNTS_TIME_BUDGET_MS = 200_000;

/** The list, a stop, a read, an update with its check and a second stop. */
const ROW_WORST_CASE_MS = 8 * CLOUDPAYMENTS_TIMEOUT_MS;

export type ReconcileDiscountsResult = {
  processed: number;
  /** Rows with something left undone; the next run tries them again. */
  failedCount: number;
  /** Rows not tried because the time budget ran out. */
  deferredCount: number;
};

const findUnfinished = async (): Promise<UnfinishedDiscount[]> =>
  await db
    .select({ discount: subscriptionDiscount, row: userSubscription })
    .from(subscriptionDiscount)
    .innerJoin(
      userSubscription,
      eq(subscriptionDiscount.userSubscriptionId, userSubscription.id)
    )
    .where(ne(subscriptionDiscount.status, "finished"))
    // Least recently tried first, so failing rows cannot starve the others.
    .orderBy(asc(subscriptionDiscount.updatedAt));

/**
 * Send the row behind the ones not tried yet. A row an accept has just touched
 * is left alone: its `updatedAt` says which attempt was the last.
 */
const markTried = async (
  { id, userId }: SubscriptionDiscount,
  now: Date
): Promise<void> => {
  await underUserLock(userId, async (tx) => {
    await tx
      .update(subscriptionDiscount)
      .set({ updatedAt: now })
      .where(
        and(
          eq(subscriptionDiscount.id, id),
          lt(
            subscriptionDiscount.updatedAt,
            new Date(now.getTime() - PENDING_MIN_AGE_MS)
          )
        )
      );
  });
};

export const reconcileDiscounts = async ({
  timeBudgetMs = DISCOUNTS_TIME_BUDGET_MS,
}: {
  timeBudgetMs?: number;
} = {}): Promise<ReconcileDiscountsResult> => {
  const deadline = Date.now() + timeBudgetMs;
  const unfinished = await findUnfinished();
  let processed = 0;
  let failedCount = 0;

  for (const entry of unfinished) {
    if (Date.now() + ROW_WORST_CASE_MS > deadline) {
      break;
    }

    try {
      await reconcileDiscount(entry, new Date());
      processed++;
    } catch (error) {
      failedCount++;
      console.error(
        `${LOG_PREFIX} Failed for discount ${entry.discount.id} of user ${entry.discount.userId}:`,
        error
      );
    }

    try {
      await markTried(entry.discount, new Date());
    } catch (error) {
      console.error(`${LOG_PREFIX} Row not marked ${entry.discount.id}`, error);
    }
  }

  const deferredCount = unfinished.length - processed - failedCount;
  if (deferredCount > 0) {
    console.warn(
      `${LOG_PREFIX} Out of time: ${deferredCount} discounts left for the next run`
    );
  }

  return { processed, failedCount, deferredCount };
};
