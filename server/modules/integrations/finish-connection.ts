import {
  type AttemptKind,
  attemptKindOf,
} from "@/server/modules/integrations/app-return";
import {
  getIntegrationProvider,
  type IntegrationProviderId,
  isOAuthProvider,
  type OAuthProvider,
  toMcpTarget,
} from "@/server/modules/integrations/catalog";
import { sealCredentials } from "@/server/modules/integrations/credentials";
import { toIntegrationError } from "@/server/modules/integrations/integration-error";
import { isServiceFailure } from "@/server/modules/integrations/is-service-failure";
import { listMcpTools } from "@/server/modules/integrations/mcp-client";
import {
  exchangeCode,
  hashState,
  OAuthRequestError,
  type TokenSet,
  toOAuthError,
} from "@/server/modules/integrations/oauth-client";
import { openOAuthFlow } from "@/server/modules/integrations/oauth-flow-secret";
import {
  readAccountTokenVersion,
  replaceConnection,
} from "@/server/modules/integrations/queries/connections";
import { consumeOAuthState } from "@/server/modules/integrations/queries/oauth-states";
import { toIntegrationTools } from "@/server/modules/integrations/tool-definitions";
import { watchServiceFailure } from "@/server/modules/integrations/watch-service-health";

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

/** The branch that ended a connection, for the log. */
type FailureCause =
  | "no_state"
  /** An app's attempt finished as a website's, or the other way round. */
  | "wrong_kind"
  /** The app sent a value that is not one of ours. */
  | "unreadable_return"
  | "unknown_state"
  | "service_error"
  | "no_code"
  | "switched_off"
  | "issuer_mismatch"
  | "missing_scopes"
  /** The account's sessions were ended while the connection was made. */
  | "account_changed"
  | "exception";

type LogLevel = "warn" | "error";

/**
 * Every `failed` result leaves this one line (a thrown database or decryption
 * error is a 500 without it). A warning is for what the user did (declined,
 * unticked a permission, followed an old link); anything else is an error.
 * Nothing of the callback's address goes in but a standard `error` value.
 */
export const logFailure = (
  level: LogLevel,
  details: {
    provider: IntegrationProviderId | null;
    reason: FinishConnectionFailure;
    cause: FailureCause;
  } & Record<string, unknown>
): void => {
  console[level]("[integrations] could not finish a connection", details);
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
 * since then is not connected. `kind` is what the caller may finish: the
 * website's callback a website attempt, the app's endpoint an app one.
 */
export const finishConnection = async (
  userId: string,
  { state, code, error, issuer }: CallbackParams,
  enabledProviders: ReadonlySet<IntegrationProviderId>,
  kind: AttemptKind
): Promise<FinishConnectionResult> => {
  // Before anything is read: the other kind's attempt must not be consumed.
  if (attemptKindOf(state) !== kind) {
    logFailure("warn", {
      provider: null,
      reason: "expired",
      cause: "wrong_kind",
    });

    return { kind: "failed", provider: null, reason: "expired" };
  }
  // Read first: what ends the account's sessions from here on stops the write.
  const tokenVersion = await readAccountTokenVersion(userId);
  const stateHash = state ? hashState(state) : null;
  const stored = stateHash ? await consumeOAuthState(stateHash, userId) : null;
  if (!(stateHash && stored)) {
    logFailure("warn", {
      provider: null,
      reason: "expired",
      cause: stateHash ? "unknown_state" : "no_state",
    });

    return { kind: "failed", provider: null, reason: "expired" };
  }
  const { provider: providerId, sealedPayload } = stored;
  const fail = (
    reason: FinishConnectionFailure,
    cause: FailureCause,
    details: Record<string, unknown> = {},
    level: LogLevel = "error"
  ): FinishConnectionResult => {
    logFailure(level, {
      provider: providerId,
      reason,
      cause,
      ...details,
    });

    return { kind: "failed", provider: providerId, reason };
  };

  if (error || !code) {
    const isDeclined = error === "access_denied" || !error;
    if (!isDeclined) {
      watchServiceFailure(providerId, userId, "unavailable");
    }

    return fail(
      isDeclined ? "declined" : "service_unavailable",
      error ? "service_error" : "no_code",
      { oauthError: error ? toOAuthError(error) : undefined },
      isDeclined ? "warn" : "error"
    );
  }

  const provider = getIntegrationProvider(providerId);
  if (!(enabledProviders.has(providerId) && isOAuthProvider(provider))) {
    return fail("service_unavailable", "switched_off");
  }

  const flow = openOAuthFlow(sealedPayload, stateHash);
  // RFC 9207: an answer of another authorization server is not ours.
  if (issuer !== null && issuer !== flow.server.issuer) {
    return fail("expired", "issuer_mismatch");
  }

  try {
    const tokens = await exchangeCode(provider, flow, code);
    if (hasMissingScopes(provider, tokens)) {
      return fail("missing_permissions", "missing_scopes", {}, "warn");
    }
    const definitions = await listMcpTools(
      toMcpTarget(provider, tokens.accessToken)
    );
    const written = await replaceConnection(tokenVersion, {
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
    if (written === "account_changed") {
      return fail("expired", "account_changed", {}, "warn");
    }

    return { kind: "connected", provider: providerId };
  } catch (failure) {
    const oauthFailure = failure instanceof OAuthRequestError ? failure : null;
    const failureCode = oauthFailure?.code ?? toIntegrationError(failure).code;
    if (isServiceFailure(failure)) {
      watchServiceFailure(providerId, userId, failureCode);
    }
    return fail("service_unavailable", "exception", {
      code: failureCode,
      step: oauthFailure?.step,
      status: oauthFailure?.status,
      oauthError: oauthFailure?.oauthError,
      errorName: failure instanceof Error ? failure.name : "unknown",
    });
  }
};
