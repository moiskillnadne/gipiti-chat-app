import { and, eq } from "drizzle-orm";

import { DEFAULT_CURRENCY_CODE } from "@/lib/billing/constants";
import { db } from "@/server/db/connection";
import { balance, referral, user } from "@/server/db/schema";

import { decideReferralBlock } from "./referral-policy";

/**
 * Records that a new account came through a referral link. A code counts only
 * while its owner has a verified email and a ruble balance; any other code
 * leaves no row. The first code recorded for an account stays.
 */
export const recordReferral = async ({
  friendUserId,
  referralCode,
}: {
  friendUserId: string;
  referralCode: string;
}): Promise<void> => {
  const [referrer] = await db
    .select({ id: user.id, deviceId: user.signupDeviceId })
    .from(user)
    .innerJoin(balance, eq(balance.userId, user.id))
    .where(
      and(
        eq(user.referralCode, referralCode),
        eq(user.emailVerified, true),
        eq(balance.currencyCode, DEFAULT_CURRENCY_CODE)
      )
    )
    .limit(1);

  if (!referrer || referrer.id === friendUserId) {
    return;
  }

  const [friend] = await db
    .select({
      withheldReason: user.signupBonusWithheldReason,
      deviceId: user.signupDeviceId,
    })
    .from(user)
    .where(eq(user.id, friendUserId))
    .limit(1);

  if (!friend) {
    return;
  }

  const blockedReason = decideReferralBlock({
    friendWithheldReason: friend.withheldReason,
    friendDeviceId: friend.deviceId,
    referrerDeviceId: referrer.deviceId,
  });

  const [recorded] = await db
    .insert(referral)
    .values({ friendUserId, referrerUserId: referrer.id, blockedReason })
    .onConflictDoNothing({ target: referral.friendUserId })
    .returning({ id: referral.id });

  // Never both accounts on one line: who invited whom stays in the database.
  if (recorded) {
    console.info("[referral] recorded", {
      referralId: recorded.id,
      blockedReason,
    });
  }
};
