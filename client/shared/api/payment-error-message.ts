import { DOMAIN_API_ERROR_MESSAGE_KEYS } from "@/client/shared/api/domain-error-keys";
import {
  type ErrorMessage,
  readErrorDataMoney,
} from "@/client/shared/api/error-message";
import {
  getApiErrorCode,
  getApiErrorMessageKey,
  getApiErrorReason,
} from "@/client/shared/api/errors";
import { formatCurrency } from "@/lib/billing/money";

const keys = DOMAIN_API_ERROR_MESSAGE_KEYS;

/** Reasons that mean "this request cannot be repeated as it is: start again". */
const RETRY_WITH_FRESH_KEY_REASONS: ReadonlySet<string> = new Set([
  "idempotency_key_spent",
  "idempotency_key_mismatch",
  "idempotency_key_required",
  "idempotency_key_invalid",
]);

/** `{ min, max }` text values of `invalid_amount`, or undefined without both bounds. */
const readAmountBounds = (
  error: unknown
): { min: string; max: string } | undefined => {
  const min = readErrorDataMoney(error, "min");
  const max = readErrorDataMoney(error, "max");
  if (!(min && max)) {
    return;
  }

  return {
    min: formatCurrency(min.amountMinor, min.currencyCode),
    max: formatCurrency(max.amountMinor, max.currencyCode),
  };
};

/**
 * Which text to show when `POST /payment-intents` (a subscription purchase or
 * a top-up) failed. Refusals the user can act on have their own text; an
 * unknown reason falls back to the generic text of the error's code, and a
 * failed `fetch` to the "no connection" one.
 *
 * Returns `null` when the call was cancelled by the page itself.
 */
export const getPaymentIntentErrorMessage = (
  error: unknown
): ErrorMessage | null => {
  const code = getApiErrorCode(error);
  const reason = getApiErrorReason(error) ?? "";

  if (code === "CONFLICT" && reason === "already_subscribed") {
    return { key: keys.paymentAlreadySubscribed, values: {} };
  }
  if (RETRY_WITH_FRESH_KEY_REASONS.has(reason)) {
    return { key: keys.paymentRetry, values: {} };
  }
  if (code === "BAD_REQUEST" && reason === "invalid_plan") {
    return { key: keys.paymentInvalidPlan, values: {} };
  }
  if (code === "BAD_REQUEST" && reason === "invalid_amount") {
    const bounds = readAmountBounds(error);
    if (bounds) {
      return { key: keys.paymentInvalidAmount, values: bounds };
    }
  }
  if (code === "FORBIDDEN" && reason === "topup_unavailable") {
    return { key: keys.paymentTopupUnavailable, values: {} };
  }
  if (code === "FORBIDDEN" && reason === "subscription_required") {
    return { key: keys.paymentSubscriptionRequired, values: {} };
  }
  if (code === "TOO_MANY_REQUESTS") {
    return { key: keys.paymentTooManyAttempts, values: {} };
  }

  const genericKey = getApiErrorMessageKey(error);

  return genericKey === null ? null : { key: genericKey, values: {} };
};
