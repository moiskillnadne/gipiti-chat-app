import { isTopupAltPaymentsEnabled } from "@/server/flags";

/**
 * Whether the top-up widget offers SBP, T-Pay and SberPay to the current
 * visitor. A flag that cannot be read counts as off, so the page still opens.
 */
export const checkTopupAltPaymentsFlag = async (): Promise<boolean> => {
  try {
    return await isTopupAltPaymentsEnabled();
  } catch (error) {
    console.error(
      "[topup] Could not evaluate the isTopupAltPaymentsEnabled flag",
      error
    );

    return false;
  }
};
