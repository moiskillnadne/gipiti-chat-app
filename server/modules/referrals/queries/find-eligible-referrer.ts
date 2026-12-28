import { and, eq } from "drizzle-orm";

import { DEFAULT_CURRENCY_CODE } from "@/lib/billing/constants";
import { db } from "@/server/db/connection";
import { balance, user } from "@/server/db/schema";

export type EligibleReferrer = { id: string; deviceId: string | null };

/**
 * The account a referral code invites for: a verified email and a ruble
 * balance. Null for any other code.
 */
export const findEligibleReferrer = async (
  referralCode: string
): Promise<EligibleReferrer | null> => {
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

  return referrer ?? null;
};
