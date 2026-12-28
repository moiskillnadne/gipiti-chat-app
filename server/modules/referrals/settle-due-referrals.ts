import { describeErrorSafely } from "@/server/modules/alerts/describe-error-safely";

import { notifyReferrer, type ReferrerNotice } from "./notify-referrer";
import {
  findDueReferralIds,
  findRefundedReferralIds,
  findUnrecordedPaymentReferralIds,
} from "./queries/find-referrals-to-settle";
import { reconcileReferral } from "./reconcile-referral";

/** How many referrals of each kind one run takes. */
const BATCH_SIZE = 200;

// The route has 300 s. No new referral is taken after the first limit, and no
// new email is started after the second.
export const PAYOUT_TIME_BUDGET_MS = 240_000;
const EMAIL_TIME_BUDGET_MS = 280_000;

export type SettleReferralsResult = {
  processedCount: number;
  failedCount: number;
  /** Taken by the queries but left for the next run, for lack of time. */
  remainingCount: number;
};

/**
 * Sends the letters one after another, beside the payouts, so that a slow mail
 * service never holds money up.
 */
const createEmailQueue = (startedAt: number) => {
  let sending: Promise<void> = Promise.resolve();

  const send = async (notice: ReferrerNotice): Promise<void> => {
    if (Date.now() - startedAt >= EMAIL_TIME_BUDGET_MS) {
      console.error("[referral] bonus email not sent", {
        referrerUserId: notice.referrerUserId,
        reason: "out of time",
      });
      return;
    }
    await notifyReferrer(notice);
  };

  return {
    add: (notice: ReferrerNotice): void => {
      sending = sending.then(() => send(notice));
    },
    drain: (): Promise<void> => sending,
  };
};

/**
 * The cron's pass: inviter payouts that are due, payments a webhook missed and
 * refunds not yet reflected. Each referral is its own transaction; a failed one
 * is counted and does not stop the rest.
 */
export const settleDueReferrals = async (
  now: Date = new Date()
): Promise<SettleReferralsResult> => {
  const startedAt = Date.now();
  const referralIds = [
    ...new Set([
      ...(await findDueReferralIds(now, BATCH_SIZE)),
      ...(await findUnrecordedPaymentReferralIds(BATCH_SIZE)),
      ...(await findRefundedReferralIds(BATCH_SIZE)),
    ]),
  ];
  const emails = createEmailQueue(startedAt);
  let processedCount = 0;
  let failedCount = 0;

  for (const referralId of referralIds) {
    if (Date.now() - startedAt >= PAYOUT_TIME_BUDGET_MS) {
      break;
    }
    processedCount += 1;

    try {
      const notice = await reconcileReferral(referralId, now);
      if (notice) {
        emails.add(notice);
      }
    } catch (error) {
      failedCount += 1;
      console.error("[referral] reconcile failed", {
        referralId,
        ...describeErrorSafely(error),
      });
    }
  }

  await emails.drain();

  return {
    processedCount,
    failedCount,
    remainingCount: referralIds.length - processedCount,
  };
};
