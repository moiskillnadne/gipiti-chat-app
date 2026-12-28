import { unstable_rethrow } from "next/navigation";

import { parseReferralCode } from "@/lib/auth/referral-cookie";
import { isReferralProgramEnabled } from "@/server/flags";
import { describeErrorSafely } from "@/server/modules/alerts/describe-error-safely";
import { auth } from "@/server/modules/auth/next-auth";
import { findEligibleReferrer } from "@/server/modules/referrals/queries/find-eligible-referrer";

export type InviteRedirect = "/" | "/chat";

/**
 * Where a visitor of an invite link goes instead of seeing the invitation, or
 * null to show it. The flag asked is the inviter's.
 */
export const resolveInviteRedirect = async (
  code: string
): Promise<InviteRedirect | null> => {
  const referralCode = parseReferralCode(code);
  if (!referralCode) {
    return "/";
  }

  const session = await auth();
  if (session?.user) {
    return "/chat";
  }

  try {
    const referrer = await findEligibleReferrer(referralCode);
    const isInviting =
      referrer !== null &&
      (await isReferralProgramEnabled.run({
        identify: { user: { id: referrer.id } },
      }));

    return isInviting ? null : "/";
  } catch (error) {
    unstable_rethrow(error);
    // Never the message: a failed query's lists the code it asked for.
    console.error(
      "[referral] Could not open an invite link",
      describeErrorSafely(error)
    );

    return "/";
  }
};
