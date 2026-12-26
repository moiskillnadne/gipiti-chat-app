import { isIntegrationsEnabled } from "@/server/flags";

/** Whether integrations are on for the visitor. Unreadable counts as off. */
export const checkIntegrationsFlag = async (): Promise<boolean> => {
  try {
    return await isIntegrationsEnabled();
  } catch (error) {
    console.error(
      "[integrations] Could not evaluate the isIntegrationsEnabled flag",
      error
    );

    return false;
  }
};
