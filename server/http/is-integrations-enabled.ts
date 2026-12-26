import { isIntegrationsEnabled } from "@/server/flags";

/**
 * The flag for an account, named explicitly: a bearer caller has no cookie for
 * the flag SDK to read. A flag that cannot be read counts as off.
 */
export const isIntegrationsEnabledForUser = async (
  userId: string
): Promise<boolean> => {
  try {
    return await isIntegrationsEnabled.run({
      identify: { user: { id: userId } },
    });
  } catch (error) {
    console.warn("[integrations] could not read the flag", {
      errorName: error instanceof Error ? error.name : "unknown",
    });
    return false;
  }
};
