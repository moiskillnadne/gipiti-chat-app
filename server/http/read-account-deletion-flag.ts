import { isAccountDeletionEnabled } from "@/server/flags";

/**
 * Whether account deletion is offered to this account, asked by `/me` and by
 * the deletion requests alike. The user is named explicitly: a bearer caller
 * has no cookie for the flag SDK to read. A flag that cannot be read counts
 * as off. Never rejects.
 */
export const readAccountDeletionFlag = async (
  userId: string
): Promise<boolean> => {
  try {
    return await isAccountDeletionEnabled.run({
      identify: { user: { id: userId } },
    });
  } catch (error) {
    console.warn("[account-deletion] could not read the flag", {
      flag: "isAccountDeletionEnabled",
      errorName: error instanceof Error ? error.name : "unknown",
    });

    return false;
  }
};
