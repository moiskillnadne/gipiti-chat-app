import {
  type AccessAfterDisconnect,
  readAccessAfterDisconnect,
} from "@/server/modules/integrations/access-after-disconnect";
import {
  type IntegrationProviderId,
  listIntegrationProviders,
} from "@/server/modules/integrations/catalog";
import { isProviderConfigured } from "@/server/modules/integrations/integration-config";
import {
  type ConnectionSummary,
  listConnectionsOfUser,
} from "@/server/modules/integrations/queries/connections";

export type IntegrationView = {
  provider: IntegrationProviderId;
  name: string;
  connection: ConnectionSummary | null;
  accessAfterDisconnect: AccessAfterDisconnect;
};

/**
 * The enabled services of the catalog with the user's connection. A service
 * this deployment cannot connect is left out, unless it is already connected.
 */
export const listIntegrations = async (
  userId: string,
  enabledProviders: ReadonlySet<IntegrationProviderId>
): Promise<IntegrationView[]> => {
  const connections = await listConnectionsOfUser(userId);
  const connectedIds = connections.map((row) => row.provider);

  return listIntegrationProviders()
    .filter(({ id }) => enabledProviders.has(id))
    .map((provider) => ({
      provider: provider.id,
      name: provider.name,
      connection:
        connections.find((row) => row.provider === provider.id) ?? null,
      accessAfterDisconnect: readAccessAfterDisconnect(
        provider.id,
        connectedIds
      ),
    }))
    .filter(
      ({ provider, connection }) =>
        connection !== null || isProviderConfigured(provider)
    );
};
