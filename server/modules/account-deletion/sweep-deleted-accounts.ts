import { asc, gt, sql } from "drizzle-orm";

import { db } from "@/server/db/connection";
import { user } from "@/server/db/schema";
import { deleteAccountContent } from "@/server/modules/account-deletion/queries/delete-account-content";
import { describeErrorSafely } from "@/server/modules/alerts/describe-error-safely";
import { closeIntentsOfDeletedAccount } from "@/server/modules/payments/queries/close-intents-of-deleted-account";

/** Far longer than any request that was in flight can run. */
export const SWEEP_WINDOW_MS = 48 * 60 * 60 * 1000;

/** No account is started after this: the cron has other steps to run. */
export const SWEEP_TIME_BUDGET_MS = 20_000;

/** A lock somebody holds is left to the next run. */
const LOCK_TIMEOUT = "2s";
const STATEMENT_TIMEOUT = "10s";

export type SweepDeletedAccountsResult = {
  sweptCount: number;
  /** Left for the next run. */
  failedCount: number;
  /** Not started for lack of time. */
  deferredCount: number;
};

/**
 * Takes once more what was saved for a recently deleted account after its
 * deletion (a long turn, a sweep that died with its function).
 */
export const sweepDeletedAccounts = async (
  now: Date = new Date(),
  { timeBudgetMs = SWEEP_TIME_BUDGET_MS }: { timeBudgetMs?: number } = {}
): Promise<SweepDeletedAccountsResult> => {
  const deadline = Date.now() + timeBudgetMs;
  const accounts = await db
    .select({ id: user.id })
    .from(user)
    .where(gt(user.deletedAt, new Date(now.getTime() - SWEEP_WINDOW_MS)))
    // The ones about to leave the window first.
    .orderBy(asc(user.deletedAt));
  const result = { sweptCount: 0, failedCount: 0, deferredCount: 0 };

  for (const { id: userId } of accounts) {
    if (Date.now() >= deadline) {
      result.deferredCount =
        accounts.length - result.sweptCount - result.failedCount;
      console.warn("[account-deletion] sweep out of time", {
        deferredCount: result.deferredCount,
      });
      break;
    }
    // One failing account must not stop the others.
    try {
      await db.transaction(async (tx) => {
        await tx.execute(sql.raw(`SET LOCAL lock_timeout = '${LOCK_TIMEOUT}'`));
        await tx.execute(
          sql.raw(`SET LOCAL statement_timeout = '${STATEMENT_TIMEOUT}'`)
        );
        await closeIntentsOfDeletedAccount({ userId, now }, tx);
        await deleteAccountContent(userId, tx);
      });
      result.sweptCount++;
    } catch (error) {
      result.failedCount++;
      console.error("[account-deletion] sweep failed", {
        userId,
        ...describeErrorSafely(error),
      });
    }
  }

  return result;
};
