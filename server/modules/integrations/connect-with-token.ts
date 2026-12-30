import {
  getIntegrationProvider,
  type IntegrationProviderId,
  isTokenProvider,
  toMcpTarget,
} from "@/server/modules/integrations/catalog";
import { sealCredentials } from "@/server/modules/integrations/credentials";
import { isProviderConfigured } from "@/server/modules/integrations/integration-config";
import {
  failureNumbersOf,
  toIntegrationError,
} from "@/server/modules/integrations/integration-error";
import { isServiceFailure } from "@/server/modules/integrations/is-service-failure";
import { listMcpTools } from "@/server/modules/integrations/mcp-client";
import {
  readAccountTokenVersion,
  replaceConnection,
} from "@/server/modules/integrations/queries/connections";
import { readPastedToken } from "@/server/modules/integrations/read-pasted-token";
import {
  type RawToolDefinition,
  toIntegrationTools,
} from "@/server/modules/integrations/tool-definitions";
import { watchServiceFailure } from "@/server/modules/integrations/watch-service-health";

export type ConnectWithTokenResult =
  | { kind: "connected" }
  /** Malformed, or refused by the service. */
  | { kind: "invalid_token" }
  | { kind: "not_configured" }
  | { kind: "service_unavailable" };

/** The service answered 401 or 403: the token is what is wrong. */
const REFUSED_CODES: ReadonlySet<string> = new Set([
  "needs_reauth",
  "no_permission",
]);

/**
 * Connects a service with a token the user pasted. Reading the tools with it
 * is the check: nothing is stored unless the service listed some, so a
 * connection that works survives a bad token.
 *
 * The token is a secret: it goes to the service and, sealed, to the database.
 * No log line or error made here carries it.
 */
export const connectWithToken = async (
  userId: string,
  providerId: IntegrationProviderId,
  pastedToken: string
): Promise<ConnectWithTokenResult> => {
  const provider = getIntegrationProvider(providerId);
  if (!(isProviderConfigured(providerId) && isTokenProvider(provider))) {
    return { kind: "not_configured" };
  }
  const token = readPastedToken(pastedToken);
  if (!token) {
    return { kind: "invalid_token" };
  }

  // Read first: what ends the account's sessions from here on stops the write.
  const tokenVersion = await readAccountTokenVersion(userId);
  let definitions: RawToolDefinition[];
  try {
    definitions = await listMcpTools(toMcpTarget(provider, token));
  } catch (error) {
    // Only the code and numbers: a message may repeat what the service said.
    const { code } = toIntegrationError(error);
    console.warn("[integrations] could not connect with a token", {
      provider: providerId,
      code,
      ...failureNumbersOf(error),
      errorName: error instanceof Error ? error.name : "unknown",
    });

    if (REFUSED_CODES.has(code)) {
      return { kind: "invalid_token" };
    }
    if (isServiceFailure(error)) {
      watchServiceFailure(providerId, userId, code);
    }

    return { kind: "service_unavailable" };
  }

  const tools = toIntegrationTools(provider, definitions);
  if (tools.length === 0) {
    console.warn("[integrations] a token gave no tools", {
      provider: providerId,
    });
    watchServiceFailure(providerId, userId, "unavailable");

    return { kind: "service_unavailable" };
  }
  const stored = await replaceConnection(tokenVersion, {
    userId,
    provider: providerId,
    accountLabel: null,
    sealedCredentials: sealCredentials(
      { kind: "token", accessToken: token },
      { userId, provider: providerId }
    ),
    accessTokenExpiresAt: null,
    tools,
    toolsReadAt: new Date(),
  });
  if (stored === "account_changed") {
    console.warn("[integrations] the account changed while connecting", {
      provider: providerId,
    });

    return { kind: "service_unavailable" };
  }

  return { kind: "connected" };
};
