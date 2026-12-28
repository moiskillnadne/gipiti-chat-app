import { eq } from "drizzle-orm";

import { type DatabaseExecutor, db } from "@/server/db/connection";
import { type Referral, referral } from "@/server/db/schema";

import type { ReferrerNotice } from "./notify-referrer";
import {
  findQualifyingPayment,
  type QualifyingPayment,
} from "./queries/find-qualifying-payment";
import { lockReferrer } from "./queries/lock-referrer";
import { sumIntentRefunds } from "./queries/sum-intent-refunds";
import { calculateReferrerDueAt } from "./referral-policy";
import { settleFriendBonus } from "./settle-friend-bonus";
import { settleReferrerBonus } from "./settle-referrer-bonus";

/** The payment the row already names; it is chosen once. */
const readStoredPayment = ({
  paymentIntentId,
  paymentAmountMinor,
  paidAt,
}: Referral): QualifyingPayment | null =>
  paymentIntentId !== null && paymentAmountMinor !== null && paidAt !== null
    ? { intentId: paymentIntentId, amountMinor: paymentAmountMinor, paidAt }
    : null;

const reconcileLocked = async (
  row: Referral,
  now: Date,
  executor: DatabaseExecutor
): Promise<ReferrerNotice | null> => {
  const stored = readStoredPayment(row);
  const payment =
    stored ?? (await findQualifyingPayment(row.friendUserId, executor));
  if (!payment) {
    return null;
  }

  const refundedMinor = await sumIntentRefunds(
    { userId: row.friendUserId, paymentIntentId: payment.intentId },
    executor
  );
  const remainingPaymentMinor = Math.max(
    0,
    payment.amountMinor - refundedMinor
  );
  const referrerDueAt =
    row.referrerDueAt ?? calculateReferrerDueAt(payment.paidAt);
  const isReferrerDue = row.referrerSettledAt === null && referrerDueAt <= now;

  // Before any balance is locked; see the lock order below.
  if (isReferrerDue && row.referrerUserId) {
    await lockReferrer(row.referrerUserId, executor);
  }

  const friendBonusMinor = await settleFriendBonus(
    {
      referral: row,
      paymentIntentId: payment.intentId,
      remainingPaymentMinor,
    },
    executor
  );
  const decision = isReferrerDue
    ? await settleReferrerBonus(
        {
          referral: row,
          paymentIntentId: payment.intentId,
          paidAt: payment.paidAt,
          remainingPaymentMinor,
        },
        executor
      )
    : null;

  if (stored && friendBonusMinor === null && !decision) {
    return null;
  }

  const isPaid = decision?.outcome === "paid";
  await executor
    .update(referral)
    .set({
      paymentIntentId: payment.intentId,
      paymentAmountMinor: payment.amountMinor,
      paidAt: payment.paidAt,
      referrerDueAt,
      ...(friendBonusMinor === null ? {} : { friendBonusMinor }),
      ...(decision
        ? {
            referrerOutcome: decision.outcome,
            referrerSettledAt: now,
            referrerBonusMinor: isPaid ? decision.bonusMinor : null,
          }
        : {}),
      updatedAt: now,
    })
    .where(eq(referral.id, row.id));

  return isPaid && row.referrerUserId
    ? { referrerUserId: row.referrerUserId, bonusMinor: decision.bonusMinor }
    : null;
};

/**
 * Brings one referral to the state its payments and refunds call for: the
 * friend's bonus, its take-back after a refund and the inviter's payout once
 * due. Everything happens in one transaction, and a repeat changes nothing.
 *
 * Lock order, the same for every caller: the `Referral` row, then the inviter
 * (advisory lock), then balances (the friend's, then the inviter's). An inviter
 * is always an older account than the friend, so two settlements cannot wait
 * for each other in a circle.
 *
 * Sends nothing: the one call that settled the payout gets the notice, after
 * the commit, and passes it to `notifyReferrer` without holding up its own
 * work. Every other call gets null.
 */
export const reconcileReferral = async (
  referralId: string,
  now: Date = new Date()
): Promise<ReferrerNotice | null> =>
  await db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(referral)
      .where(eq(referral.id, referralId))
      .for("update")
      .limit(1);

    if (!row || row.blockedReason) {
      return null;
    }

    return await reconcileLocked(row, now, tx);
  });
