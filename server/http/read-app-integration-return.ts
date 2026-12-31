import { isAppIntegrationReturnEnabled } from "@/server/flags";

/**
 * Whether this account may connect a service from the mobile app, named
 * explicitly: a bearer caller has no cookie for the flag SDK to read. A flag
 * that cannot be read counts as off. Never rejects.
 */
export const readAppIntegrationReturn = async (
  userId: string
): Promise<boolean> => {
  try {
    return await isAppIntegrationReturnEnabled.run({
      identify: { user: { id: userId } },
    });
  } catch (error) {
    console.warn("[integrations] could not read the flag", {
      flag: "isAppIntegrationReturnEnabled",
      errorName: error instanceof Error ? error.name : "unknown",
    });

    return false;
  }
};
