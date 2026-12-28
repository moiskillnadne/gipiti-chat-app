import { eq } from "drizzle-orm";

import { DEFAULT_CURRENCY_CODE } from "@/lib/billing/constants";
import type { DatabaseExecutor } from "@/server/db/connection";
import { balance, transaction } from "@/server/db/schema";

/**
 * Takes a friend's referral bonus back after a refund of the payment it was
 * paid for, from the top-up pool only. Floored at zero: a pool already below
 * zero (API debt) is left alone, and nothing is recorded when nothing can be
 * taken. Returns what was taken. Run it inside the caller's transaction.
 */
export const debitReferralBonus = async (
  {
    userId,
    amount,
    referralId,
    paymentIntentId,
  }: {
    userId: string;
    amount: number;
    referralId: string;
    paymentIntentId: string;
  },
  executor: DatabaseExecutor
): Promise<number> => {
  const [row] = await executor
    .select()
    .from(balance)
    .where(eq(balance.userId, userId))
    .for("update")
    .limit(1);

  if (!row || row.currencyCode !== DEFAULT_CURRENCY_CODE) {
    return 0;
  }

  const debitAmount = Math.max(0, Math.min(amount, row.topupAmount));
  if (debitAmount === 0) {
    return 0;
  }

  const topupBalanceAfter = row.topupAmount - debitAmount;
  await executor
    .update(balance)
    .set({ topupAmount: topupBalanceAfter, updatedAt: new Date() })
    .where(eq(balance.userId, userId));

  await executor.insert(transaction).values({
    userId,
    type: "referral_friend_bonus",
    currencyCode: row.currencyCode,
    pool: "topup",
    amount: -debitAmount,
    subscriptionBalanceAfter: row.subscriptionAmount,
    topupBalanceAfter,
    referenceType: "referral",
    referenceId: referralId,
    description: "Referral friend bonus taken back after a refund",
    metadata: { paymentIntentId },
  });

  return debitAmount;
};
