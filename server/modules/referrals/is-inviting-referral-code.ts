import { parseReferralCode } from "@/lib/auth/referral-cookie";
import { isReferralProgramEnabled } from "@/server/flags";

import { findEligibleReferrer } from "./queries/find-eligible-referrer";

/**
 * Whether a referral code invites right now: it has the right form, its owner
 * may invite (`findEligibleReferrer`) and the program is on for that owner.
 * The flag asked is the inviter's.
 *
 * @throws whatever the lookup or the flag throws; a failed query's message
 * lists the code, so log it only through `describeErrorSafely`
 */
export const isInvitingReferralCode = async (
  code: string
): Promise<boolean> => {
  const referralCode = parseReferralCode(code);
  if (!referralCode) {
    return false;
  }

  const referrer = await findEligibleReferrer(referralCode);

  return (
    referrer !== null &&
    (await isReferralProgramEnabled.run({
      identify: { user: { id: referrer.id } },
    }))
  );
};
