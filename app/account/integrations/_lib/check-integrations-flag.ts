import { INTEGRATION_FLAGS } from "@/server/flags";

/**
 * Whether any service is on for the visitor. An unreadable flag counts as off.
 */
export const checkIntegrationsFlag = async (): Promise<boolean> => {
  const results = await Promise.all(
    Object.values(INTEGRATION_FLAGS).map(async (integrationFlag) => {
      try {
        return await integrationFlag();
      } catch (error) {
        console.error(
          `[integrations] Could not evaluate the ${integrationFlag.key} flag`,
          error
        );

        return false;
      }
    })
  );

  return results.includes(true);
};
