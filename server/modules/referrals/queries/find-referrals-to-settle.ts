import { and, asc, eq, gt, isNull, lte, sql } from "drizzle-orm";

import { calculateReferralBonus } from "@/lib/billing/referral-bonus";
import { db } from "@/server/db/connection";
import { paymentIntent, referral, transaction } from "@/server/db/schema";

import { isQualifyingPayment } from "./find-qualifying-payment";

/** Inviter payouts whose hold is over, the longest overdue first. */
export const findDueReferralIds = async (
  now: Date,
  limit: number
): Promise<string[]> => {
  const rows = await db
    .select({ id: referral.id })
    .from(referral)
    .where(
      and(
        isNull(referral.referrerSettledAt),
        isNull(referral.blockedReason),
        lte(referral.referrerDueAt, now)
      )
    )
    .orderBy(asc(referral.referrerDueAt))
    .limit(limit);

  return rows.map(({ id }) => id);
};

/** Friends who paid and whose payment no webhook recorded. */
export const findUnrecordedPaymentReferralIds = async (
  limit: number
): Promise<string[]> => {
  const rows = await db
    .selectDistinct({ id: referral.id, createdAt: referral.createdAt })
    .from(referral)
    .innerJoin(
      paymentIntent,
      and(
        eq(paymentIntent.userId, referral.friendUserId),
        isQualifyingPayment()
      )
    )
    .where(
      and(isNull(referral.paymentIntentId), isNull(referral.blockedReason))
    )
    .orderBy(asc(referral.createdAt))
    .limit(limit);

  return rows.map(({ id }) => id);
};

/** Friend bonuses that are worth more than what is left of the payment. */
export const findRefundedReferralIds = async (
  limit: number
): Promise<string[]> => {
  const rows = await db
    .select({
      id: referral.id,
      paymentAmountMinor: referral.paymentAmountMinor,
      friendBonusMinor: referral.friendBonusMinor,
      refundedMinor: sql<string>`coalesce(sum((${transaction.metadata}->>'refundedAmount')::bigint), 0)`,
    })
    .from(referral)
    .innerJoin(
      transaction,
      and(
        eq(transaction.userId, referral.friendUserId),
        eq(transaction.type, "refund"),
        sql`${transaction.metadata}->>'paymentIntentId' = ${referral.paymentIntentId}::text`
      )
    )
    .where(gt(referral.friendBonusMinor, 0))
    .groupBy(referral.id);

  return rows
    .filter(
      ({ paymentAmountMinor, friendBonusMinor, refundedMinor }) =>
        calculateReferralBonus(
          (paymentAmountMinor ?? 0) - Number(refundedMinor)
        ) < (friendBonusMinor ?? 0)
    )
    .slice(0, limit)
    .map(({ id }) => id);
};
