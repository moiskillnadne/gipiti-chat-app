import { GatewayAuthenticationError, GatewayError } from "@ai-sdk/gateway";
import { APICallError, ToolChoiceViolationError } from "ai";

import {
  LookupError,
  type LookupErrorCode,
} from "@/server/integrations/web-search/lookup-error";

export type SearchFailure =
  /** Our credential or balance is refused: nobody can search. */
  | { kind: "refused"; code: 401 | 402 | 403 }
  /** Probably not on our side; matters when it repeats. */
  | {
      kind: "unavailable";
      code:
        | number
        | "timeout"
        | "network"
        | "unusable_answer"
        | LookupErrorCode;
    };

/**
 * 400 and 404: of our request only the query or the address changes, so when
 * they repeat it is the gateway that changed (for one, a search provider
 * dropping its no-training commitment).
 */
const UNAVAILABLE_STATUSES: ReadonlySet<number> = new Set([
  400, 404, 408, 424, 429,
]);

/**
 * A used-up balance or key budget, under whatever status it comes. Only at the
 * start of the message: further on it may be the user's query echoed back.
 */
const SPENDING_REFUSAL =
  /^(?:(?:api key|team|project) )?(?:budget exceeded|insufficient (?:funds|credits|balance))/i;

/**
 * `generateText` replaces the gateway's authentication error by one of another
 * class with no status: `GatewayError` in production, else this same name.
 */
const AUTHENTICATION_ERROR_NAMES: ReadonlySet<string> = new Set([
  "GatewayError",
  "GatewayAuthenticationError",
]);

/** Whether this is the gateway's authentication error, rewritten or not. */
export const isAuthenticationError = (error: Error): boolean =>
  GatewayAuthenticationError.isInstance(error) ||
  AUTHENTICATION_ERROR_NAMES.has(error.name);

const classifyGatewayError = (error: GatewayError): SearchFailure | null => {
  const { statusCode, cause, message } = error;

  if (statusCode === 402 || SPENDING_REFUSAL.test(message)) {
    return { kind: "refused", code: 402 };
  }
  if (statusCode === 401 || statusCode === 403) {
    return { kind: "refused", code: statusCode };
  }
  // No answer at all arrives as a 500 caused by a call that has no status.
  if (APICallError.isInstance(cause) && cause.statusCode === undefined) {
    return { kind: "unavailable", code: "network" };
  }
  // An error made of a successful answer: its body could not be read.
  if (statusCode < 400) {
    return { kind: "unavailable", code: "unusable_answer" };
  }

  return statusCode >= 500 || UNAVAILABLE_STATUSES.has(statusCode)
    ? { kind: "unavailable", code: statusCode }
    : null;
};

/**
 * What a failed search or page reading says about the search service. An allow
 * list: `null` (our own refusal of the input, anything else) is never reported.
 */
export const classifySearchFailure = (
  error: unknown,
  { isPageRead = false }: { isPageRead?: boolean } = {}
): SearchFailure | null => {
  if (error instanceof LookupError) {
    // A page read's tool error may be about the address the user gave.
    return error.code === "tool_error" && isPageRead
      ? null
      : { kind: "unavailable", code: error.code };
  }
  // The helper answered without calling the tool it was told to call.
  if (ToolChoiceViolationError.isInstance(error)) {
    // A filtered answer is about this query, not about the service.
    return error.finishReason === "content-filter"
      ? null
      : { kind: "unavailable", code: "no_tool_result" };
  }
  if (!(error instanceof Error)) {
    return null;
  }
  // The lookup's own deadline; a stop is an `AbortError`.
  if (error.name === "TimeoutError") {
    return { kind: "unavailable", code: "timeout" };
  }
  if (isAuthenticationError(error)) {
    return { kind: "refused", code: 401 };
  }

  return GatewayError.isInstance(error) ? classifyGatewayError(error) : null;
};

/**
 * Of the errors of several page reads, the one that says most about the
 * service, so that a refusal is not hidden behind another page's error.
 */
export const pickTellingError = (errors: unknown[]): unknown => {
  const kinds = errors.map(
    (error) => classifySearchFailure(error, { isPageRead: true })?.kind
  );
  const refused = kinds.indexOf("refused");
  const index = refused === -1 ? kinds.indexOf("unavailable") : refused;

  return errors[Math.max(index, 0)];
};
