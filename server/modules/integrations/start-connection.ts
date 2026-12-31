import {
  getIntegrationProvider,
  type IntegrationProviderId,
  isOAuthProvider,
} from "@/server/modules/integrations/catalog";
import {
  isProviderConfigured,
  OAUTH_STATE_TTL_MS,
} from "@/server/modules/integrations/integration-config";
import { isServiceFailure } from "@/server/modules/integrations/is-service-failure";
import {
  beginOAuthFlow,
  hashState,
  OAuthRequestError,
} from "@/server/modules/integrations/oauth-client";
import { sealOAuthFlow } from "@/server/modules/integrations/oauth-flow-secret";
import { insertOAuthState } from "@/server/modules/integrations/queries/oauth-states";
import { watchServiceFailure } from "@/server/modules/integrations/watch-service-health";

export type StartConnectionResult =
  | { kind: "started"; authorizationUrl: string }
  | { kind: "not_configured" }
  | { kind: "service_unavailable" };

/**
 * Prepares the consent screen of a service and remembers who was sent there.
 * `statePrefix` marks an attempt of the app (`toAppStatePrefix`).
 */
export const startConnection = async (
  userId: string,
  providerId: IntegrationProviderId,
  statePrefix?: string
): Promise<StartConnectionResult> => {
  const provider = getIntegrationProvider(providerId);
  // A service connected by a token has no consent screen.
  if (!(isProviderConfigured(providerId) && isOAuthProvider(provider))) {
    return { kind: "not_configured" };
  }

  try {
    const { authorizationUrl, state, flow } = await beginOAuthFlow(
      provider,
      statePrefix
    );
    const stateHash = hashState(state);
    await insertOAuthState({
      stateHash,
      userId,
      provider: providerId,
      sealedPayload: sealOAuthFlow(flow, stateHash),
      expiresAt: new Date(Date.now() + OAUTH_STATE_TTL_MS),
    });

    return { kind: "started", authorizationUrl };
  } catch (error) {
    if (error instanceof OAuthRequestError) {
      console.error("[integrations] could not start a connection", {
        provider: providerId,
        code: error.code,
        step: error.step,
        status: error.status,
        oauthError: error.oauthError,
      });
      if (isServiceFailure(error)) {
        watchServiceFailure(providerId, userId, error.code);
      }
      return { kind: "service_unavailable" };
    }
    throw error;
  }
};
