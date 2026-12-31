import { isAccountDeletionEnabled } from "@/server/flags";

/**
 * Whether the visitor may delete their account. A flag that cannot be read
 * counts as off: the page then has no row for it.
 */
export const checkAccountDeletionFlag = async (): Promise<boolean> => {
  try {
    return await isAccountDeletionEnabled();
  } catch (error) {
    console.error(
      "[account-deletion] Could not evaluate the isAccountDeletionEnabled flag",
      error
    );

    return false;
  }
};
