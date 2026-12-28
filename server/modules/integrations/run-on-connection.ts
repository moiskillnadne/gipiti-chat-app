import type { IntegrationConnection } from "@/server/db/schema";
import {
  getAccessToken,
  refreshAccessToken,
} from "@/server/modules/integrations/access-token";
import {
  getIntegrationProvider,
  toMcpTarget,
} from "@/server/modules/integrations/catalog";
import { endAccess } from "@/server/modules/integrations/end-access";
import {
  type ConnectionRun,
  logCallFailed,
} from "@/server/modules/integrations/failure-log";
import {
  failureNumbersOf,
  type IntegrationFailureCode,
  isUnauthorized,
  toIntegrationError,
} from "@/server/modules/integrations/integration-error";
import { isServiceFailure } from "@/server/modules/integrations/is-service-failure";
import type { McpTarget } from "@/server/modules/integrations/mcp-client";
import {
  watchLostAccess,
  watchServiceFailure,
} from "@/server/modules/integrations/watch-service-health";

/**
 * Counts a failed call or list toward the alerts. Not the reads for card
 * labels: one card makes several at once.
 */
const watchFailure = (
  { id, provider }: IntegrationConnection,
  { operation }: ConnectionRun,
  error: unknown,
  code: IntegrationFailureCode
): void => {
  if (operation === "labels") {
    return;
  }
  if (isServiceFailure(error)) {
    watchServiceFailure(provider, id, code);
  }
  // Not `rejected`: a 400 is often the model's bad argument.
  if (code === "no_permission") {
    watchLostAccess(provider, id, code);
  }
};

/**
 * Runs one MCP request with the connection's token. A 401 means the request
 * was not carried out, so it is safe to renew the token and send it once more,
 * even when it writes. A second 401 means the access is gone.
 *
 * Every failure leaves as an `IntegrationError`, with one log line: `call
 * failed`, or `access ended` when this request is what ended the access.
 */
export const runOnConnection = async <T>(
  connection: IntegrationConnection,
  description: ConnectionRun,
  abortSignal: AbortSignal | undefined,
  run: (target: McpTarget) => Promise<T>
): Promise<T> => {
  const provider = getIntegrationProvider(connection.provider);
  const runWith = (accessToken: string): Promise<T> =>
    run(toMcpTarget(provider, accessToken, abortSignal));
  let isAccessEndLogged = false;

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
        isAccessEndLogged = await endAccess(
          connection,
          connection.tokenVersion + 1,
          "refused_after_refresh"
        );
      }
      throw error;
    }
  } catch (error) {
    // The user pressed stop: the chat handles it as an abort.
    if (abortSignal?.aborted) {
      throw error;
    }
    const failure = toIntegrationError(error);
    if (!(isAccessEndLogged || failure.isAccessEndLogged)) {
      logCallFailed(connection, description, {
        code: failure.code,
        ...failureNumbersOf(error),
        errorName: error instanceof Error ? error.name : "unknown",
      });
    }
    watchFailure(connection, description, error, failure.code);
    throw failure;
  }
};
