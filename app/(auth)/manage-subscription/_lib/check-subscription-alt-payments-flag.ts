import { isSubscriptionAltPaymentsEnabled } from "@/server/flags";

/**
 * Whether the subscription widget offers SBP and T-Pay to the current visitor.
 * A flag that cannot be read counts as off, so the page still opens.
 */
export const checkSubscriptionAltPaymentsFlag = async (): Promise<boolean> => {
  try {
    return await isSubscriptionAltPaymentsEnabled();
  } catch (error) {
    console.error(
      "[subscription] Could not evaluate the isSubscriptionAltPaymentsEnabled flag",
      error
    );

    return false;
  }
};
