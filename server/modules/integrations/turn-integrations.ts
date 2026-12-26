import {
  getIntegrationProvider,
  type IntegrationProviderId,
} from "@/server/modules/integrations/catalog";
import { getIntegrationAccess } from "@/server/modules/integrations/get-integration-access";
import { listConnectionsOfUser } from "@/server/modules/integrations/queries/connections";

/** A service the model may use in this turn, as the tool descriptions name it. */
export type TurnIntegration = {
  provider: IntegrationProviderId;
  name: string;
  modelHint: string;
};

/**
 * The services connected by the user, for the tools of a chat turn. One whose
 * access has run out is still listed: the tool set must not change inside a
 * chat, and the call itself tells the user to connect it again.
 *
 * Never rejects: a turn without its integrations is better than no answer.
 */
export const listTurnIntegrations = async ({
  userId,
  isEnabled,
}: {
  userId: string;
  isEnabled: boolean;
}): Promise<TurnIntegration[]> => {
  if (!isEnabled) {
    return [];
  }
  try {
    const connections = await listConnectionsOfUser(userId);
    if (
      connections.length === 0 ||
      (await getIntegrationAccess({ userId, isEnabled })) !== "available"
    ) {
      return [];
    }

    return connections.map(({ provider }) => {
      const { name, modelHint } = getIntegrationProvider(provider);

      return { provider, name, modelHint };
    });
  } catch (error) {
    console.error("[integrations] could not read the user's services", error);

    return [];
  }
};
