import { GatewayError, GatewayRateLimitError } from "@ai-sdk/gateway";
import { APICallError, RetryError } from "ai";
import type { StreamErrorCode } from "@/lib/chat/stream-error-codes";

const MAX_CAUSE_DEPTH = 8;

const HTTP_BAD_REQUEST = 400;
const HTTP_REQUEST_TIMEOUT = 408;
const HTTP_PAYLOAD_TOO_LARGE = 413;
const HTTP_UNPROCESSABLE = 422;
const HTTP_TOO_MANY_REQUESTS = 429;
const HTTP_BAD_GATEWAY = 502;
const HTTP_SERVICE_UNAVAILABLE = 503;
const HTTP_GATEWAY_TIMEOUT = 504;

/**
 * Provider error codes that mean "the prompt does not fit the model", read
 * from the structured error body (`error.code`, `error.type`, `code`, `type`),
 * never from the message text.
 */
const CONTEXT_TOO_LONG_PROVIDER_CODES: ReadonlySet<string> = new Set([
  "context_length_exceeded",
  "model_context_window_exceeded",
]);

const UNAVAILABLE_STATUSES: ReadonlySet<number> = new Set([
  HTTP_REQUEST_TIMEOUT,
  HTTP_BAD_GATEWAY,
  HTTP_SERVICE_UNAVAILABLE,
  HTTP_GATEWAY_TIMEOUT,
]);

type UnknownRecord = Record<string, unknown>;

const isRecord = (value: unknown): value is UnknownRecord =>
  typeof value === "object" && value !== null;

/** The error and everything it wraps (RetryError's last error, `cause`). */
const unwrapErrorChain = (error: unknown): unknown[] => {
  const chain: unknown[] = [];
  let current: unknown = error;
  for (
    let depth = 0;
    depth < MAX_CAUSE_DEPTH && current !== undefined;
    depth++
  ) {
    chain.push(current);
    if (RetryError.isInstance(current)) {
      current = current.lastError;
    } else if (isRecord(current) && "cause" in current) {
      current = current.cause;
    } else {
      break;
    }
  }
  return chain;
};

const readStatusCode = (error: unknown): number | undefined => {
  if (APICallError.isInstance(error) || GatewayError.isInstance(error)) {
    return typeof error.statusCode === "number" ? error.statusCode : undefined;
  }
  return;
};

const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return;
  }
};

/** String values of the structured code fields of a provider error body. */
const readProviderCodes = (body: unknown): string[] => {
  if (!isRecord(body)) {
    return [];
  }
  const nested = isRecord(body.error) ? body.error : undefined;
  return [body.code, body.type, nested?.code, nested?.type].filter(
    (value): value is string => typeof value === "string"
  );
};

const isContextTooLongCall = (error: unknown): boolean => {
  if (!APICallError.isInstance(error)) {
    return false;
  }
  const bodies: unknown[] = [error.data];
  if (typeof error.responseBody === "string") {
    bodies.push(parseJson(error.responseBody));
  }
  return bodies
    .flatMap(readProviderCodes)
    .some((code) => CONTEXT_TOO_LONG_PROVIDER_CODES.has(code));
};

const isTimeoutError = (error: unknown): boolean =>
  isRecord(error) && error.name === "TimeoutError";

/**
 * The installed `@ai-sdk/gateway` (3.0.57) builds `GatewayTimeoutError` but does
 * not export it, so it is recognised by being a gateway error with that class
 * name (a structural check, not message text). Its status is 408 as well.
 */
const isGatewayTimeout = (error: unknown): boolean =>
  GatewayError.isInstance(error) && error.name === "GatewayTimeoutError";

/**
 * Turns whatever failed a chat turn into one machine code for the stream's
 * `error` chunk. The browser localizes the code; the provider's own message
 * never leaves the server. Pure, synchronous and total: it never throws and
 * always returns one of `STREAM_ERROR_CODES`.
 */
export const toStreamErrorCode = (error: unknown): StreamErrorCode => {
  try {
    const chain = unwrapErrorChain(error);

    if (chain.some(isContextTooLongCall)) {
      return "chat_stream:context_too_long";
    }

    // The gateway's own error class wins over whatever status it carries.
    if (chain.some((item) => GatewayRateLimitError.isInstance(item))) {
      return "chat_stream:rate_limited";
    }
    if (chain.some(isGatewayTimeout)) {
      return "chat_stream:unavailable";
    }

    const status = chain.map(readStatusCode).find((code) => code !== undefined);

    if (status === HTTP_PAYLOAD_TOO_LARGE) {
      return "chat_stream:too_large";
    }
    if (status === HTTP_TOO_MANY_REQUESTS) {
      return "chat_stream:rate_limited";
    }
    if (status !== undefined && UNAVAILABLE_STATUSES.has(status)) {
      return "chat_stream:unavailable";
    }
    // A 400/422 that carries no recognisable context-length signal.
    if (status === HTTP_BAD_REQUEST || status === HTTP_UNPROCESSABLE) {
      return "chat_stream:failed";
    }
    // The request never got an HTTP answer (connection reset, timeout).
    const isNetworkFailure = chain.some(
      (item) =>
        isTimeoutError(item) ||
        (APICallError.isInstance(item) && item.statusCode === undefined)
    );
    if (isNetworkFailure) {
      return "chat_stream:unavailable";
    }
    return "chat_stream:failed";
  } catch {
    return "chat_stream:failed";
  }
};
