import { DOMAIN_API_ERROR_MESSAGE_KEYS } from "@/client/shared/api/domain-error-keys";
import {
  type ErrorMessage,
  readErrorDataMoney,
  readErrorDataNumber,
} from "@/client/shared/api/error-message";
import {
  getApiErrorCode,
  getApiErrorMessageKey,
  getApiErrorReason,
} from "@/client/shared/api/errors";
import { formatCurrency } from "@/lib/billing/money";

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
 * How long to wait, for the text of a 429: the text key of the unit (seconds,
 * minutes or hours) and the count in it. Rounded up so the user never retries
 * too early. The unit words live in `ru.errors.json`, not here.
 */
export const getRetryAfterMessage = (
  seconds: number
): { key: ErrorMessage["key"]; count: number } => {
  const keys = DOMAIN_API_ERROR_MESSAGE_KEYS;
  if (seconds < SECONDS_PER_MINUTE) {
    return {
      key: keys.apiKeyTooManyRequestsSeconds,
      count: Math.max(1, Math.ceil(seconds)),
    };
  }
  if (seconds < SECONDS_PER_HOUR) {
    return {
      key: keys.apiKeyTooManyRequestsMinutes,
      count: Math.ceil(seconds / SECONDS_PER_MINUTE),
    };
  }

  return {
    key: keys.apiKeyTooManyRequestsHours,
    count: Math.ceil(seconds / SECONDS_PER_HOUR),
  };
};

/** `create` asks for the password; changing and revoking do not. */
export type ApiKeyAction = "create" | "other";

const toFormError = (
  target: ApiKeyErrorTarget,
  key: ErrorMessage["key"],
  values: Record<string, string> = {}
): ApiKeyFormError => ({ target, message: { key, values } });

/** "Paid X of Y", from the `data.paid` and `data.required` of the refusal. */
const getPurchaseRequiredError = (error: unknown): ApiKeyFormError => {
  const paid = readErrorDataMoney(error, "paid");
  const required = readErrorDataMoney(error, "required");
  if (!(paid && required)) {
    return toFormError("form", "api.FORBIDDEN");
  }

  return toFormError(
    "form",
    DOMAIN_API_ERROR_MESSAGE_KEYS.apiKeyPurchaseRequired,
    {
      paid: formatCurrency(paid.amountMinor, paid.currencyCode),
      required: formatCurrency(required.amountMinor, required.currencyCode),
    }
  );
};

const getForbiddenError = (
  reason: string | undefined,
  error: unknown
): ApiKeyFormError => {
  const keys = DOMAIN_API_ERROR_MESSAGE_KEYS;

  switch (reason) {
    case "invalid_password":
      return toFormError("password", keys.apiKeyInvalidPassword);
    case "password_not_set":
      return toFormError("form", keys.apiKeyPasswordNotSet);
    case "api_keys_unavailable":
      return toFormError("form", keys.apiKeysUnavailable);
    case "email_not_verified":
      return toFormError("form", keys.apiKeyEmailNotVerified);
    case "purchase_required":
      return getPurchaseRequiredError(error);
    case "subscription_required":
      return toFormError("form", keys.apiKeySubscriptionRequired);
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
export const getApiKeyFormError = (
  error: unknown,
  action: ApiKeyAction = "other"
): ApiKeyFormError | null => {
  const code = getApiErrorCode(error);
  const reason = getApiErrorReason(error);
  const keys = DOMAIN_API_ERROR_MESSAGE_KEYS;

  if (code === "FORBIDDEN") {
    return getForbiddenError(reason, error);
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
      const { key, count } = getRetryAfterMessage(retryAfterSeconds);

      return toFormError("form", key, { count: String(count) });
    }
  }
  if (code === "SERVICE_UNAVAILABLE" && action === "create") {
    // Only making a key checks the password, so only it has this limiter.
    return toFormError("form", keys.apiKeyLimiterUnavailable);
  }

  const genericKey = getApiErrorMessageKey(error);

  return genericKey === null ? null : toFormError("form", genericKey);
};
