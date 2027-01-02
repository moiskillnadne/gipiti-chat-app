import { type DatabaseExecutor, db } from "@/server/db/connection";
import { lockSubscriptionOfUser } from "@/server/modules/subscription/queries/lock-subscription-of-user";

/**
 * One short transaction under `lockSubscriptionOfUser`. Every write of a
 * `SubscriptionDiscount` row and every read that decides one goes through it
 * (or through a transaction that already holds the lock). Never call the
 * provider inside.
 */
export const underUserLock = async <Result>(
  userId: string,
  work: (executor: DatabaseExecutor) => Promise<Result>
): Promise<Result> =>
  await db.transaction(async (tx) => {
    await lockSubscriptionOfUser({ userId }, tx);
    return await work(tx);
  });
