import { MCPClientError } from "@ai-sdk/mcp";
import { causeChain } from "@/server/db/unique-violation";
import {
  failureNumbersOf,
  IntegrationError,
  type IntegrationFailureCode,
} from "@/server/modules/integrations/integration-error";
import {
  type OAuthFailureCode,
  OAuthRequestError,
} from "@/server/modules/integrations/oauth-client";

/**
 * Whether a failure is the service's own, for the alert about a broken
 * service. An allow-list: what is not known to be the service's fault (our
 * database, our keys, our code, a request it refused) is not counted.
 */

/** An `IntegrationError` of another code tells of the user or the request. */
const SERVICE_CODES: ReadonlySet<IntegrationFailureCode> = new Set([
  "timeout",
  "unavailable",
]);
/**
 * No usable answer from the authorization server. `server_unavailable` covers
 * Google's refused client too, which breaks the service for everyone.
 */
const UNUSABLE_OAUTH_CODES: ReadonlySet<OAuthFailureCode> = new Set([
  "server_unavailable",
  "invalid_answer",
]);
const HTTP_SERVER_ERROR = 500;
/** JSON-RPC "internal error". Other codes blame the request or are unknown. */
const INTERNAL_RPC_ERROR = -32_603;
/** What the MCP client puts in an error it makes up itself for a lost stream. */
const CLIENT_TRANSPORT_PREFIX = "MCP HTTP Transport Error";
/** What `fetch` of Node says when it got no answer or lost it. */
const FETCH_FAILURES: ReadonlySet<string> = new Set([
  "fetch failed",
  "terminated",
]);

export const isServiceFailure = (error: unknown): boolean => {
  if (error instanceof IntegrationError && !SERVICE_CODES.has(error.code)) {
    return false;
  }
  const links: Error[] = causeChain(error);
  const oauthFailure = links.find((link) => link instanceof OAuthRequestError);
  if (oauthFailure) {
    return UNUSABLE_OAUTH_CODES.has(oauthFailure.code);
  }
  const { statusCode, rpcCode } = failureNumbersOf(error);
  if (statusCode !== undefined && statusCode >= HTTP_SERVER_ERROR) {
    return true;
  }
  if (links.some((link) => link.name === "TimeoutError")) {
    return true;
  }
  if (statusCode !== undefined) {
    return false;
  }
  const clientFailure = links.find((link) => MCPClientError.isInstance(link));
  if (rpcCode !== undefined) {
    return (
      rpcCode === INTERNAL_RPC_ERROR ||
      (clientFailure?.message.startsWith(CLIENT_TRANSPORT_PREFIX) ?? false)
    );
  }

  return (
    clientFailure !== undefined ||
    links.some(
      (link) => link instanceof TypeError && FETCH_FAILURES.has(link.message)
    )
  );
};
