import { DEFAULT_CURRENCY_CODE } from "@/lib/billing/constants";
import type { DatabaseExecutor } from "@/server/db/connection";
import type { Referral } from "@/server/db/schema";
import { creditBalance, getBalance } from "@/server/modules/billing/balance";

import { countPaidFriendsOfMonth } from "./queries/count-paid-friends";
import { decideReferrerPayout, type ReferrerDecision } from "./referral-policy";

/**
 * Decides and pays the inviter's side of one referral. The caller holds the
 * referral row and, when the inviter exists, the inviter's lock.
 */
export const settleReferrerBonus = async (
  {
    referral,
    paymentIntentId,
    paidAt,
    remainingPaymentMinor,
  }: {
    referral: Referral;
    paymentIntentId: string;
    paidAt: Date;
    remainingPaymentMinor: number;
  },
  executor: DatabaseExecutor
): Promise<ReferrerDecision> => {
  const { referrerUserId } = referral;
  const summary = referrerUserId
    ? await getBalance(referrerUserId, executor)
    : null;
  const paidFriendsInMonth = referrerUserId
    ? await countPaidFriendsOfMonth({ referrerUserId, paidAt }, executor)
    : 0;
  const decision = decideReferrerPayout({
    remainingPaymentMinor,
    isReferrerPayable: summary?.currencyCode === DEFAULT_CURRENCY_CODE,
    paidFriendsInMonth,
  });

  if (decision.outcome === "paid" && referrerUserId) {
    await creditBalance(
      {
        userId: referrerUserId,
        pool: "topup",
        amount: decision.bonusMinor,
        type: "referral_bonus",
        referenceType: "referral",
        referenceId: referral.id,
        description: "Referral bonus",
        metadata: { paymentIntentId },
      },
      executor
    );
  }

  return decision;
};
