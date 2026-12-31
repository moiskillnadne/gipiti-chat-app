import { eq } from "drizzle-orm";

import { DEFAULT_CURRENCY_CODE } from "@/lib/billing/constants";
import type { DatabaseExecutor } from "@/server/db/connection";
import { balance, transaction } from "@/server/db/schema";
import { ensureBalance } from "@/server/modules/billing/balance";

/** `Transaction.reference_type` of what a deleted account gave up. */
export const ACCOUNT_DELETION_REFERENCE_TYPE = "account_deletion";

/** What a deletion would forfeit now: both pools together, debt included. */
export type ForfeitAmount = { amountMinor: number; currencyCode: string };

/**
 * Whether the person has agreed to lose this much. Nothing is asked about a
 * remainder of zero or a debt.
 */
export const isForfeitConfirmed = (
  amountMinor: number,
  confirmedMinor: number | undefined
): boolean =>
  amountMinor <= 0 ||
  (confirmedMinor !== undefined && confirmedMinor >= amountMinor);

/**
 * Sets both pools of a deleted account to zero, with one `adjustment` row for
 * each pool that was not zero (a debt included). The balance row is made if
 * the account has none, and stays locked until the transaction ends, so that a
 * top-up in flight waits and then sees the account deleted. The rows keep the
 * amounts, for a dispute.
 *
 * Under that lock, returns the remainder and writes nothing when it is more
 * than the person confirmed; null when the balance is forfeited.
 */
export const forfeitBalance = async (
  {
    userId,
    confirmedMinor,
  }: { userId: string; confirmedMinor: number | undefined },
  executor: DatabaseExecutor
): Promise<ForfeitAmount | null> => {
  await ensureBalance(userId, DEFAULT_CURRENCY_CODE, executor);
  const [row] = await executor
    .select()
    .from(balance)
    .where(eq(balance.userId, userId))
    .for("update");
  const amountMinor = row.subscriptionAmount + row.topupAmount;
  if (!isForfeitConfirmed(amountMinor, confirmedMinor)) {
    return { amountMinor, currencyCode: row.currencyCode };
  }

  const pools = [
    {
      pool: "subscription",
      held: row.subscriptionAmount,
      subscriptionBalanceAfter: 0,
      topupBalanceAfter: row.topupAmount,
    },
    {
      pool: "topup",
      held: row.topupAmount,
      subscriptionBalanceAfter: 0,
      topupBalanceAfter: 0,
    },
  ] as const;
  const createdAt = Date.now();
  const rows = pools.flatMap(({ held, ...after }, index) =>
    held === 0
      ? []
      : [
          {
            ...after,
            userId,
            type: "adjustment" as const,
            currencyCode: row.currencyCode,
            amount: -held,
            referenceType: ACCOUNT_DELETION_REFERENCE_TYPE,
            referenceId: userId,
            description: "Account deleted: balance forfeited",
            // In this order in the operations list.
            createdAt: new Date(createdAt + index),
          },
        ]
  );
  if (rows.length === 0) {
    return null;
  }

  await executor
    .update(balance)
    .set({ subscriptionAmount: 0, topupAmount: 0, updatedAt: new Date() })
    .where(eq(balance.userId, userId));
  await executor.insert(transaction).values(rows);

  return null;
};
