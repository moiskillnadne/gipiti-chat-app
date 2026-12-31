import { gt } from "drizzle-orm";

import { db } from "@/server/db/connection";
import { user } from "@/server/db/schema";
import { deleteAccountContent } from "@/server/modules/account-deletion/queries/delete-account-content";
import { describeErrorSafely } from "@/server/modules/alerts/describe-error-safely";
import { closeIntentsOfDeletedAccount } from "@/server/modules/payments/queries/close-intents-of-deleted-account";

/** Far longer than any request that was in flight can run. */
export const SWEEP_WINDOW_MS = 48 * 60 * 60 * 1000;

export type SweepDeletedAccountsResult = {
  sweptCount: number;
  /** Left for the next run. */
  failedCount: number;
};

/**
 * Takes once more what was saved for a recently deleted account after its
 * deletion (a long turn, a sweep that died with its function).
 */
export const sweepDeletedAccounts = async (
  now: Date = new Date()
): Promise<SweepDeletedAccountsResult> => {
  const accounts = await db
    .select({ id: user.id })
    .from(user)
    .where(gt(user.deletedAt, new Date(now.getTime() - SWEEP_WINDOW_MS)));
  const result = { sweptCount: 0, failedCount: 0 };

  for (const { id: userId } of accounts) {
    // One failing account must not stop the others.
    try {
      await db.transaction(async (tx) => {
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
