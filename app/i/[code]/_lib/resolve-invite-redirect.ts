import { unstable_rethrow } from "next/navigation";

import { parseReferralCode } from "@/lib/auth/referral-cookie";
import { describeErrorSafely } from "@/server/modules/alerts/describe-error-safely";
import { auth } from "@/server/modules/auth/next-auth";
import { isInvitingReferralCode } from "@/server/modules/referrals/is-inviting-referral-code";

export type InviteRedirect = "/" | "/chat";

/**
 * Where a visitor of an invite link goes instead of seeing the invitation, or
 * null to show it.
 */
export const resolveInviteRedirect = async (
  code: string
): Promise<InviteRedirect | null> => {
  // A path of the wrong form goes home without a session read.
  if (!parseReferralCode(code)) {
    return "/";
  }

  const session = await auth();
  if (session?.user) {
    return "/chat";
  }

  try {
    return (await isInvitingReferralCode(code)) ? null : "/";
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
