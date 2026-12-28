import { eq } from "drizzle-orm";

import { db } from "@/server/db/connection";
import { referral, user } from "@/server/db/schema";

import { findEligibleReferrer } from "./queries/find-eligible-referrer";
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
  const referrer = await findEligibleReferrer(referralCode);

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
