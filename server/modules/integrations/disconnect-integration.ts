import type { IntegrationConnection } from "@/server/db/schema";
import {
  getIntegrationProvider,
  type IntegrationProviderId,
} from "@/server/modules/integrations/catalog";
import { openCredentials } from "@/server/modules/integrations/credentials";
import { revokeToken } from "@/server/modules/integrations/oauth-client";
import {
  deleteConnection,
  getConnectionOfUser,
  listConnectionsOfUser,
} from "@/server/modules/integrations/queries/connections";

/**
 * Google ends the access of the whole app when one of its tokens is revoked,
 * so while the other Google service stays connected the token is only deleted.
 */
const mayRevoke = async ({
  userId,
  provider,
}: IntegrationConnection): Promise<boolean> => {
  if (getIntegrationProvider(provider).auth.kind !== "google") {
    return true;
  }
  const connections = await listConnectionsOfUser(userId);

  return !connections.some(
    (other) =>
      other.provider !== provider &&
      getIntegrationProvider(other.provider).auth.kind === "google"
  );
};

const revokeAccess = async (
  connection: IntegrationConnection
): Promise<void> => {
  try {
    if (!(await mayRevoke(connection))) {
      return;
    }
    const credentials = openCredentials(
      connection.sealedCredentials,
      connection
    );
    // A pasted token is the user's own: only our copy of it is deleted.
    if (credentials.kind === "token") {
      return;
    }
    const { client, revocationEndpoint, refreshToken, accessToken } =
      credentials;
    if (revocationEndpoint) {
      await revokeToken({
        revocationEndpoint,
        client,
        token: refreshToken ?? accessToken,
      });
    }
  } catch (error) {
    // Our copy is deleted either way; the user can also end the access in the
    // service's own settings.
    console.warn("[integrations] could not revoke a token", {
      provider: connection.provider,
      errorName: error instanceof Error ? error.name : "unknown",
    });
  }
};

/** Ends a connection. Nothing connected is not an error. */
export const disconnectIntegration = async (
  userId: string,
  providerId: IntegrationProviderId
): Promise<void> => {
  const connection = await getConnectionOfUser(userId, providerId);
  if (!connection) {
    return;
  }
  await revokeAccess(connection);
  await deleteConnection(userId, connection.id);
};
