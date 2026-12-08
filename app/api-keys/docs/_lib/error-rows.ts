/** One row of the error table: what the API answers and which text explains it. */
export type ErrorRow = {
  /** `error.code` of the response body; `null` where an answer has no stable code. */
  code: string | null;
  status: number;
  /** Key under `apiKeys.docs.errors.rows` of the text for the row. */
  messageKey: string;
};

/**
 * The answers of the public API a client should handle, one row per code. A
 * unit test checks the rows against `PUBLIC_API_ERRORS` in
 * `server/modules/public-api/errors.ts`: every code of a row exists there with
 * the same HTTP status, and every code there has a row (or is named in the
 * test's list of deliberate exclusions).
 */
export const ERROR_ROWS: readonly ErrorRow[] = [
  { code: "invalid_request", status: 400, messageKey: "invalidRequest" },
  { code: "invalid_json", status: 400, messageKey: "invalidJson" },
  { code: "invalid_api_key", status: 401, messageKey: "invalidApiKey" },
  { code: "api_key_revoked", status: 401, messageKey: "apiKeyRevoked" },
  { code: "api_key_expired", status: 401, messageKey: "apiKeyExpired" },
  {
    code: "insufficient_balance",
    status: 402,
    messageKey: "insufficientBalance",
  },
  {
    code: "key_spend_limit_reached",
    status: 402,
    messageKey: "keySpendLimitReached",
  },
  { code: "api_disabled", status: 403, messageKey: "apiDisabled" },
  {
    code: "subscription_required",
    status: 403,
    messageKey: "subscriptionRequired",
  },
  { code: "email_not_verified", status: 403, messageKey: "emailNotVerified" },
  { code: "model_not_found", status: 404, messageKey: "modelNotFound" },
  { code: "model_not_supported", status: 400, messageKey: "modelNotSupported" },
  { code: "not_found", status: 404, messageKey: "notFound" },
  { code: "method_not_allowed", status: 405, messageKey: "methodNotAllowed" },
  { code: "request_too_large", status: 413, messageKey: "requestTooLarge" },
  { code: "rate_limit_exceeded", status: 429, messageKey: "rateLimitExceeded" },
  {
    code: "concurrency_limit_exceeded",
    status: 429,
    messageKey: "concurrencyLimitExceeded",
  },
  { code: "internal_error", status: 500, messageKey: "internalError" },
  { code: "upstream_error", status: 502, messageKey: "upstreamError" },
  {
    code: "service_unavailable",
    status: 503,
    messageKey: "serviceUnavailable",
  },
];
