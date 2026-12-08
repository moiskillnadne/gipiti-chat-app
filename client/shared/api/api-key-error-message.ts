import { DOMAIN_API_ERROR_MESSAGE_KEYS } from "@/client/shared/api/domain-error-keys";
import {
  type ErrorMessage,
  readErrorDataNumber,
} from "@/client/shared/api/error-message";
import {
  getApiErrorCode,
  getApiErrorMessageKey,
  getApiErrorReason,
} from "@/client/shared/api/errors";

const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3600;

/** Which part of a key form a refusal is about. `form` is the whole dialog. */
export type ApiKeyErrorTarget =
  | "name"
  | "limit"
  | "expiry"
  | "password"
  | "form";

export type ApiKeyFormError = {
  target: ApiKeyErrorTarget;
  message: ErrorMessage;
};

/**
 * "30 с", "5 мин", "2 ч": how long to wait, for the text of a 429. Rounded up
 * so the user never retries too early.
 */
export const formatRetryAfter = (seconds: number): string => {
  if (seconds < SECONDS_PER_MINUTE) {
    return `${Math.max(1, Math.ceil(seconds))} с`;
  }
  if (seconds < SECONDS_PER_HOUR) {
    return `${Math.ceil(seconds / SECONDS_PER_MINUTE)} мин`;
  }

  return `${Math.ceil(seconds / SECONDS_PER_HOUR)} ч`;
};

const toFormError = (
  target: ApiKeyErrorTarget,
  key: ErrorMessage["key"],
  values: Record<string, string> = {}
): ApiKeyFormError => ({ target, message: { key, values } });

const getForbiddenError = (reason: string | undefined): ApiKeyFormError => {
  const keys = DOMAIN_API_ERROR_MESSAGE_KEYS;

  switch (reason) {
    case "invalid_password":
      return toFormError("password", keys.apiKeyInvalidPassword);
    case "api_keys_unavailable":
      return toFormError("form", keys.apiKeysUnavailable);
    case "email_not_verified":
      return toFormError("form", keys.apiKeyEmailNotVerified);
    case "no_balance":
      return toFormError("form", keys.apiKeyNoBalance);
    default:
      return toFormError("form", "api.FORBIDDEN");
  }
};

const getBadRequestError = (reason: string | undefined): ApiKeyFormError => {
  const keys = DOMAIN_API_ERROR_MESSAGE_KEYS;

  switch (reason) {
    case "invalid_name":
      return toFormError("name", keys.apiKeyInvalidName);
    case "invalid_spend_limit":
      return toFormError("limit", keys.apiKeyInvalidSpendLimit);
    case "invalid_expiry":
      return toFormError("expiry", keys.apiKeyInvalidExpiry);
    default:
      return toFormError("form", "api.BAD_REQUEST");
  }
};

/**
 * What to show when making, changing or revoking an API key failed, and where
 * (under which field, or for the whole dialog). The refusals the user can act
 * on have their own text; anything else uses the code-based texts.
 *
 * Returns `null` when the call was cancelled by the page itself.
 */
export const getApiKeyFormError = (error: unknown): ApiKeyFormError | null => {
  const code = getApiErrorCode(error);
  const reason = getApiErrorReason(error);
  const keys = DOMAIN_API_ERROR_MESSAGE_KEYS;

  if (code === "FORBIDDEN") {
    return getForbiddenError(reason);
  }
  if (code === "BAD_REQUEST") {
    return getBadRequestError(reason);
  }
  if (code === "CONFLICT" && reason === "api_key_limit_reached") {
    const limit = readErrorDataNumber(error, "limit");
    if (limit !== undefined) {
      return toFormError("form", keys.apiKeyLimitReached, {
        limit: String(limit),
      });
    }
  }
  if (code === "TOO_MANY_REQUESTS") {
    const retryAfterSeconds = readErrorDataNumber(error, "retryAfterSeconds");
    if (retryAfterSeconds !== undefined) {
      return toFormError("form", keys.apiKeyTooManyRequests, {
        time: formatRetryAfter(retryAfterSeconds),
      });
    }
  }
  if (code === "SERVICE_UNAVAILABLE") {
    return toFormError("form", keys.apiKeyLimiterUnavailable);
  }

  const genericKey = getApiErrorMessageKey(error);

  return genericKey === null ? null : toFormError("form", genericKey);
};
