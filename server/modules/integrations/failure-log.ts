import type { IntegrationConnection } from "@/server/db/schema";
import type { IntegrationProviderId } from "@/server/modules/integrations/catalog";
import type { IntegrationFailureCode } from "@/server/modules/integrations/integration-error";
import type {
  OAuthFailureCode,
  OAuthRequestError,
} from "@/server/modules/integrations/oauth-client";

/**
 * The `[integrations]` lines about failures, in one place, so that what they
 * may hold is easy to check: our ids, codes, numbers and tool names. Never a
 * token, an argument, the service's words, an error message or a title.
 */

/** What a request to the service was for. */
export type ConnectionRun =
  /** `labels`: a read made only to name things on the confirmation card. */
  { operation: "call" | "labels"; toolName: string } | { operation: "list" };

export type AccessEndCause =
  | "grant_rejected"
  | "client_refused"
  /** A pasted token, or a server that gave no refresh token. */
  | "no_refresh_token"
  | "refused_after_refresh";

type LoggedConnection = Pick<IntegrationConnection, "id" | "provider">;

const connectionFields = ({
  id,
  provider,
}: LoggedConnection): {
  provider: IntegrationProviderId;
  connectionId: string;
} => ({ provider, connectionId: id });

/** Only a vendor's tool name of the stored list is known to be public. */
const toLoggedToolName = (
  { tools }: Pick<IntegrationConnection, "tools">,
  run: ConnectionRun
): string | undefined => {
  if (run.operation === "list") {
    return "tools/list";
  }

  return tools.some(({ name }) => name === run.toolName)
    ? run.toolName
    : undefined;
};

export const logCallFailed = (
  connection: IntegrationConnection,
  run: ConnectionRun,
  failure: {
    code: IntegrationFailureCode;
    rpcCode?: number;
    statusCode?: number;
    errorName: string;
  }
): void => {
  console.warn("[integrations] call failed", {
    ...connectionFields(connection),
    operation: run.operation,
    toolName: toLoggedToolName(connection, run),
    ...failure,
  });
};

export const logAccessEnded = (
  connection: LoggedConnection,
  cause: AccessEndCause,
  failure?: OAuthRequestError
): void => {
  console.warn("[integrations] access ended", {
    ...connectionFields(connection),
    cause,
    oauthError: failure?.oauthError,
    status: failure?.status,
  });
};

/** `error` when our own client is refused: our configuration is what is wrong. */
export const logTokenNotRenewed = (
  connection: LoggedConnection,
  level: "warn" | "error",
  failure: {
    code: OAuthFailureCode | "unknown";
    status?: number;
    oauthError?: string;
  }
): void => {
  console[level]("[integrations] token not renewed", {
    ...connectionFields(connection),
    ...failure,
  });
};

/** A read only: a change answered with an error is `change not made`. */
export const logToolAnsweredError = (
  connection: LoggedConnection,
  toolName: string
): void => {
  console.warn("[integrations] tool answered with an error", {
    ...connectionFields(connection),
    toolName,
    isWrite: false,
  });
};

/**
 * An approved change that did not end well. `toolName` was checked against the
 * stored list when the action was proposed.
 */
export const logChangeNotMade = ({
  id,
  connectionId,
  provider,
  toolName,
  status,
  code,
}: {
  id: string;
  /** Null once the connection was deleted or replaced. */
  connectionId: string | null;
  provider: IntegrationProviderId;
  toolName: string;
  status: "failed" | "unknown";
  code: IntegrationFailureCode | "answered_error" | "unsupported_question";
}): void => {
  console.warn("[integrations] change not made", {
    provider,
    connectionId: connectionId ?? undefined,
    actionId: id,
    toolName,
    status,
    code,
  });
};
