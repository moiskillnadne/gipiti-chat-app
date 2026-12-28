import { INTEGRATION_FLAGS } from "@/server/flags";
import {
  INTEGRATION_PROVIDER_IDS,
  type IntegrationProviderId,
} from "@/server/modules/integrations/catalog";

/**
 * The services switched on for an account, named explicitly: a bearer caller
 * has no cookie for the flag SDK to read. Each flag is read on its own, and one
 * that cannot be read counts as off. Never rejects.
 */
export const readEnabledIntegrations = async (
  userId: string
): Promise<ReadonlySet<IntegrationProviderId>> => {
  const providers = await Promise.all(
    INTEGRATION_PROVIDER_IDS.map(
      async (provider): Promise<IntegrationProviderId | null> => {
        try {
          const isEnabled = await INTEGRATION_FLAGS[provider].run({
            identify: { user: { id: userId } },
          });

          return isEnabled ? provider : null;
        } catch (error) {
          console.warn("[integrations] could not read the flag", {
            provider,
            errorName: error instanceof Error ? error.name : "unknown",
          });

          return null;
        }
      }
    )
  );

  return new Set(providers.filter((provider) => provider !== null));
};
