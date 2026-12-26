import { isAccountRedesignEnabled } from "@/server/flags";

/**
 * Whether the new account area is on for the current visitor. A flag that
 * cannot be read counts as off: the old pages stay the account.
 */
export const checkAccountRedesignFlag = async (): Promise<boolean> => {
  try {
    return await isAccountRedesignEnabled();
  } catch (error) {
    console.error(
      "[account] Could not evaluate the isAccountRedesignEnabled flag",
      error
    );

    return false;
  }
};
