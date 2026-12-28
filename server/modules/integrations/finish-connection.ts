import {
  getIntegrationProvider,
  type IntegrationProviderId,
  isOAuthProvider,
  type OAuthProvider,
  toMcpTarget,
} from "@/server/modules/integrations/catalog";
import { sealCredentials } from "@/server/modules/integrations/credentials";
import { toIntegrationError } from "@/server/modules/integrations/integration-error";
import { listMcpTools } from "@/server/modules/integrations/mcp-client";
import {
  exchangeCode,
  hashState,
  OAuthRequestError,
  type TokenSet,
} from "@/server/modules/integrations/oauth-client";
import { openOAuthFlow } from "@/server/modules/integrations/oauth-flow-secret";
import { replaceConnection } from "@/server/modules/integrations/queries/connections";
import { consumeOAuthState } from "@/server/modules/integrations/queries/oauth-states";
import { toIntegrationTools } from "@/server/modules/integrations/tool-definitions";

export type FinishConnectionFailure =
  /** The link is old, was used, or belongs to another account. */
  | "expired"
  | "declined"
  /** The user unticked something on the consent screen. */
  | "missing_permissions"
  | "service_unavailable";

export type FinishConnectionResult =
  | { kind: "connected"; provider: IntegrationProviderId }
  | {
      kind: "failed";
      provider: IntegrationProviderId | null;
      reason: FinishConnectionFailure;
    };

export type CallbackParams = {
  state: string | null;
  code: string | null;
  error: string | null;
  issuer: string | null;
};

/** Google lets the user untick a scope; Linear names other scopes than asked. */
const hasMissingScopes = (
  { auth }: OAuthProvider,
  { grantedScopes }: TokenSet
): boolean =>
  auth.kind === "google" &&
  grantedScopes !== null &&
  auth.scopes.some((scope) => !grantedScopes.includes(scope));

/**
 * The user is back from the consent screen: exchange the code, check that the
 * server answers with these tokens, and store the connection. `userId` is the
 * signed-in user, who must be the one that started. A service switched off
 * since then is not connected.
 */
export const finishConnection = async (
  userId: string,
  { state, code, error, issuer }: CallbackParams,
  enabledProviders: ReadonlySet<IntegrationProviderId>
): Promise<FinishConnectionResult> => {
  const stateHash = state ? hashState(state) : null;
  const stored = stateHash ? await consumeOAuthState(stateHash, userId) : null;
  if (!(stateHash && stored)) {
    return { kind: "failed", provider: null, reason: "expired" };
  }
  const { provider: providerId, sealedPayload } = stored;
  const fail = (reason: FinishConnectionFailure): FinishConnectionResult => ({
    kind: "failed",
    provider: providerId,
    reason,
  });

  if (error || !code) {
    return fail(
      error === "access_denied" || !error ? "declined" : "service_unavailable"
    );
  }

  const provider = getIntegrationProvider(providerId);
  if (!(enabledProviders.has(providerId) && isOAuthProvider(provider))) {
    return fail("service_unavailable");
  }

  const flow = openOAuthFlow(sealedPayload, stateHash);
  // RFC 9207: an answer of another authorization server is not ours.
  if (issuer !== null && issuer !== flow.server.issuer) {
    return fail("expired");
  }

  try {
    const tokens = await exchangeCode(provider, flow, code);
    if (hasMissingScopes(provider, tokens)) {
      return fail("missing_permissions");
    }
    const definitions = await listMcpTools(
      toMcpTarget(provider, tokens.accessToken)
    );
    await replaceConnection({
      userId,
      provider: providerId,
      accountLabel: tokens.accountLabel,
      sealedCredentials: sealCredentials(
        {
          accessToken: tokens.accessToken,
          refreshToken: tokens.refreshToken,
          client: flow.client,
          tokenEndpoint: flow.server.tokenEndpoint,
          revocationEndpoint: flow.server.revocationEndpoint,
        },
        { userId, provider: providerId }
      ),
      accessTokenExpiresAt: tokens.expiresAt,
      tools: toIntegrationTools(provider, definitions),
      toolsReadAt: new Date(),
    });

    return { kind: "connected", provider: providerId };
  } catch (failure) {
    const oauthFailure = failure instanceof OAuthRequestError ? failure : null;
    console.error("[integrations] could not finish a connection", {
      provider: providerId,
      code: oauthFailure?.code ?? toIntegrationError(failure).code,
      step: oauthFailure?.step,
      status: oauthFailure?.status,
      oauthError: oauthFailure?.oauthError,
      errorName: failure instanceof Error ? failure.name : "unknown",
    });

    return fail("service_unavailable");
  }
};
