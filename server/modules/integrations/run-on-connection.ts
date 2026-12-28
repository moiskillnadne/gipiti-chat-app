import type { IntegrationConnection } from "@/server/db/schema";
import {
  getAccessToken,
  refreshAccessToken,
} from "@/server/modules/integrations/access-token";
import {
  getIntegrationProvider,
  toMcpTarget,
} from "@/server/modules/integrations/catalog";
import {
  failureNumbersOf,
  IntegrationError,
  isUnauthorized,
  toIntegrationError,
} from "@/server/modules/integrations/integration-error";
import type { McpTarget } from "@/server/modules/integrations/mcp-client";
import { markNeedsReauth } from "@/server/modules/integrations/queries/connections";

/**
 * Runs one MCP request with the connection's token. A 401 means the request
 * was not carried out, so it is safe to renew the token and send it once more,
 * even when it writes. A second 401 means the access is gone.
 *
 * Every failure leaves as an `IntegrationError`; the cause is logged by name.
 */
export const runOnConnection = async <T>(
  connection: IntegrationConnection,
  abortSignal: AbortSignal | undefined,
  run: (target: McpTarget) => Promise<T>
): Promise<T> => {
  const provider = getIntegrationProvider(connection.provider);
  const runWith = (accessToken: string): Promise<T> =>
    run(toMcpTarget(provider, accessToken, abortSignal));

  try {
    try {
      return await runWith(await getAccessToken(connection));
    } catch (error) {
      if (!isUnauthorized(error)) {
        throw error;
      }
    }
    try {
      return await runWith(await refreshAccessToken(connection));
    } catch (error) {
      if (isUnauthorized(error)) {
        // The refresh raised the version by one.
        await markNeedsReauth(connection.id, connection.tokenVersion + 1);
      }
      throw error;
    }
  } catch (error) {
    // The user pressed stop: the chat handles it as an abort.
    if (abortSignal?.aborted) {
      throw error;
    }
    const failure = toIntegrationError(error);
    if (!(error instanceof IntegrationError)) {
      console.warn("[integrations] call failed", {
        provider: connection.provider,
        connectionId: connection.id,
        code: failure.code,
        ...failureNumbersOf(error),
        errorName: error instanceof Error ? error.name : "unknown",
      });
    }
    throw failure;
  }
};
