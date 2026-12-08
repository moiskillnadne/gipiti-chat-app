import { isApiKeysEnabled } from "@/server/flags";

/**
 * Whether API keys are on for the current visitor. A flag that cannot be read
 * counts as off: the keys page is then a 404 and the balance page simply has
 * no API card, instead of an error page for something that is not ready.
 */
export const checkApiKeysFlag = async (): Promise<boolean> => {
  try {
    return await isApiKeysEnabled();
  } catch (error) {
    console.error(
      "[api-keys] Could not evaluate the isApiKeysEnabled flag",
      error
    );

    return false;
  }
};
