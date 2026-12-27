import { isMemoryEnabled } from "@/server/flags";

/** Whether memory is on for the visitor; unreadable counts as off. */
export const checkMemoryFlag = async (): Promise<boolean> => {
  try {
    return await isMemoryEnabled();
  } catch (error) {
    console.error(
      "[memory] Could not evaluate the isMemoryEnabled flag",
      error
    );

    return false;
  }
};
