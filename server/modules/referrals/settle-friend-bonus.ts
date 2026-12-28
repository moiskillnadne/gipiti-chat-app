import { DEFAULT_CURRENCY_CODE } from "@/lib/billing/constants";
import { calculateReferralBonus } from "@/lib/billing/referral-bonus";
import type { DatabaseExecutor } from "@/server/db/connection";
import type { Referral } from "@/server/db/schema";
import { creditBalance, getBalance } from "@/server/modules/billing/balance";
import { debitReferralBonus } from "@/server/modules/billing/debit-referral-bonus";

/**
 * Brings the friend's bonus to what the payment is worth after refunds: credits
 * it the first time, takes the difference back when a refund lowered it.
 * Returns the new value of `friend_bonus_minor`, or null when it stays.
 */
export const settleFriendBonus = async (
  {
    referral,
    paymentIntentId,
    remainingPaymentMinor,
  }: {
    referral: Referral;
    paymentIntentId: string;
    remainingPaymentMinor: number;
  },
  executor: DatabaseExecutor
): Promise<number | null> => {
  const target = calculateReferralBonus(remainingPaymentMinor);
  const current = referral.friendBonusMinor;

  if (current === null) {
    const summary = await getBalance(referral.friendUserId, executor);
    // Kopecks must not land on a balance of another currency.
    const isPayable = summary?.currencyCode === DEFAULT_CURRENCY_CODE;
    if (!(isPayable && target > 0)) {
      return 0;
    }

    await creditBalance(
      {
        userId: referral.friendUserId,
        pool: "topup",
        amount: target,
        type: "referral_friend_bonus",
        referenceType: "referral",
        referenceId: referral.id,
        description: "Referral friend bonus",
        metadata: { paymentIntentId },
      },
      executor
    );
    return target;
  }

  if (target >= current) {
    return null;
  }

  await debitReferralBonus(
    {
      userId: referral.friendUserId,
      amount: current - target,
      referralId: referral.id,
      paymentIntentId,
    },
    executor
  );
  return target;
};
