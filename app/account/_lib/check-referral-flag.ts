import { isReferralProgramEnabled } from "@/server/flags";

/**
 * Whether the invite program is on for the current visitor. A flag that cannot
 * be read counts as off: no row in the account and no page.
 */
export const checkReferralFlag = async (): Promise<boolean> => {
  try {
    return await isReferralProgramEnabled();
  } catch (error) {
    console.error(
      "[referral] Could not evaluate the isReferralProgramEnabled flag",
      error
    );

    return false;
  }
};
