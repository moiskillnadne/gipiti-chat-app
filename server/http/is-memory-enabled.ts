import { isMemoryEnabled } from "@/server/flags";

/**
 * The flag for an account, outside a session: its owner is named explicitly. A
 * flag that cannot be read counts as off.
 */
export const isMemoryEnabledForUser = async (
  userId: string
): Promise<boolean> => {
  try {
    return await isMemoryEnabled.run({ identify: { user: { id: userId } } });
  } catch (error) {
    console.warn("[memory] could not read the flag", {
      errorName: error instanceof Error ? error.name : "unknown",
    });
    return false;
  }
};
