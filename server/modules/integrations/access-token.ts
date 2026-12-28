import type { IntegrationConnection } from "@/server/db/schema";
import {
  getIntegrationProvider,
  isOAuthProvider,
  type OAuthProvider,
} from "@/server/modules/integrations/catalog";
import {
  type OAuthCredentials,
  openCredentials,
  sealCredentials,
} from "@/server/modules/integrations/credentials";
import {
  TOKEN_REFRESH_LEASE_MS,
  TOKEN_REFRESH_MARGIN_MS,
} from "@/server/modules/integrations/integration-config";
import { IntegrationError } from "@/server/modules/integrations/integration-error";
import {
  OAuthRequestError,
  refreshTokens,
} from "@/server/modules/integrations/oauth-client";
import {
  commitRefreshedTokens,
  getConnectionOfUser,
  markNeedsReauth,
  releaseRefreshLease,
  takeRefreshLease,
} from "@/server/modules/integrations/queries/connections";

const REFRESH_WAIT_STEP_MS = 500;
const REFRESH_WAIT_STEPS = 12;
/** The server no longer accepts the client we hold. */
const CLIENT_REFUSED_ERRORS: ReadonlySet<string> = new Set([
  "invalid_client",
  "unauthorized_client",
]);

const isExpiring = (
  { accessTokenExpiresAt }: IntegrationConnection,
  marginMs: number
): boolean =>
  accessTokenExpiresAt !== null &&
  accessTokenExpiresAt.getTime() <= Date.now() + marginMs;

const accessTokenOf = (connection: IntegrationConnection): string =>
  openCredentials(connection.sealedCredentials, connection).accessToken;

/** Another request is refreshing the same tokens: wait for what it stores. */
const waitForOtherRefresh = async (
  connection: IntegrationConnection
): Promise<string> => {
  for (let step = 0; step < REFRESH_WAIT_STEPS; step++) {
    await new Promise((resolve) => setTimeout(resolve, REFRESH_WAIT_STEP_MS));
    const current = await getConnectionOfUser(
      connection.userId,
      connection.provider
    );
    if (current?.id !== connection.id) {
      throw new IntegrationError("not_connected");
    }
    if (current.status === "needs_reauth") {
      throw new IntegrationError("needs_reauth");
    }
    if (current.tokenVersion !== connection.tokenVersion) {
      return accessTokenOf(current);
    }
  }
  throw new IntegrationError("unavailable");
};

/**
 * The access cannot be renewed: connecting again is the way out. A client we
 * registered ourselves may expire or be deleted, and connecting registers a new
 * one. `unauthorized_client` is as final (RFC 6749), and some servers answer an
 * expired client secret with it. For Google both mean our own configuration is
 * wrong.
 */
const isAccessEnded = (error: unknown, { auth }: OAuthProvider): boolean => {
  if (!(error instanceof OAuthRequestError)) {
    return false;
  }

  return (
    error.code === "grant_rejected" ||
    (CLIENT_REFUSED_ERRORS.has(error.oauthError ?? "") &&
      auth.kind === "discovered")
  );
};

const requestNewTokens = async (
  connection: IntegrationConnection,
  provider: OAuthProvider,
  credentials: OAuthCredentials,
  refreshToken: string
): Promise<string> => {
  const { tokenVersion } = connection;
  try {
    const tokens = await refreshTokens(provider, {
      tokenEndpoint: credentials.tokenEndpoint,
      client: credentials.client,
      refreshToken,
    });
    const isCommitted = await commitRefreshedTokens({
      connectionId: connection.id,
      tokenVersion,
      sealedCredentials: sealCredentials(
        {
          ...credentials,
          accessToken: tokens.accessToken,
          // A server that rotates refresh tokens sends a new one.
          refreshToken: tokens.refreshToken ?? refreshToken,
        },
        connection
      ),
      accessTokenExpiresAt: tokens.expiresAt,
    });
    if (!isCommitted) {
      console.warn("[integrations] refreshed tokens were not stored", {
        connectionId: connection.id,
      });
    }

    return tokens.accessToken;
  } catch (error) {
    if (isAccessEnded(error, provider)) {
      await markNeedsReauth(connection.id, tokenVersion);
      throw new IntegrationError("needs_reauth", { cause: error });
    }
    await releaseRefreshLease(connection.id);
    throw new IntegrationError("unavailable", { cause: error });
  }
};

/**
 * Renews the access token, whatever its expiry says. What cannot be renewed, a
 * pasted token among it, ends the access.
 */
export const refreshAccessToken = async (
  connection: IntegrationConnection
): Promise<string> => {
  const credentials = openCredentials(connection.sealedCredentials, connection);
  const provider = getIntegrationProvider(connection.provider);
  if (
    !(
      credentials.kind !== "token" &&
      isOAuthProvider(provider) &&
      credentials.refreshToken
    )
  ) {
    await markNeedsReauth(connection.id, connection.tokenVersion);
    throw new IntegrationError("needs_reauth");
  }
  const { refreshToken } = credentials;
  const isLeaseTaken = await takeRefreshLease({
    connectionId: connection.id,
    tokenVersion: connection.tokenVersion,
    leaseMs: TOKEN_REFRESH_LEASE_MS,
  });

  return isLeaseTaken
    ? await requestNewTokens(connection, provider, credentials, refreshToken)
    : await waitForOtherRefresh(connection);
};

/** A token that is good for at least the next request. */
export const getAccessToken = async (
  connection: IntegrationConnection
): Promise<string> => {
  if (connection.status === "needs_reauth") {
    throw new IntegrationError("needs_reauth");
  }

  return isExpiring(connection, TOKEN_REFRESH_MARGIN_MS)
    ? await refreshAccessToken(connection)
    : accessTokenOf(connection);
};
