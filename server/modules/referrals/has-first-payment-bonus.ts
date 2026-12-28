import { and, eq, isNull } from "drizzle-orm";

import { db } from "@/server/db/connection";
import { referral } from "@/server/db/schema";

import { findQualifyingPayment } from "./queries/find-qualifying-payment";

/**
 * Whether the account's next payment can still earn the invited friend's
 * bonus: it came through a link, was not blocked and has no qualifying payment
 * yet. The payments are asked too, because the reconcile may lag behind the
 * webhook. Never throws: `/me` must not fail over a promise on a screen.
 */
export const hasFirstPaymentBonus = async (
  userId: string
): Promise<boolean> => {
  try {
    const [invited] = await db
      .select({ id: referral.id })
      .from(referral)
      .where(
        and(
          eq(referral.friendUserId, userId),
          isNull(referral.blockedReason),
          isNull(referral.paymentIntentId)
        )
      )
      .limit(1);

    // The usual account has no row and costs this one indexed query.
    if (!invited) {
      return false;
    }

    return (await findQualifyingPayment(userId, db)) === null;
  } catch (error) {
    console.error("[referral] Could not read the first payment bonus", {
      userId,
      error,
    });

    return false;
  }
};
