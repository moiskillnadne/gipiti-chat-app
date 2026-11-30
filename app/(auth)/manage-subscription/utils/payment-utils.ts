/**
 * Redirect recovery of a subscription payment. Methods that leave the page
 * (T-Pay, SberPay) bring the user back to `/manage-subscription?intentId=…`,
 * and the page finds the payment again through what is kept here.
 */

const INTENT_ID_KEY = "payment_intent_id";
const EXPIRES_AT_KEY = "payment_intent_expires_at";
const WIDGET_OPENED_KEY = "payment_widget_opened";

/**
 * What an old tab (before the payments moved to `/api/v1`) left behind, keyed
 * by the session id of the legacy intent. A legacy session cannot be polled
 * on v1, so these are only ever removed.
 */
const LEGACY_STORAGE_KEYS = [
  "payment_session_id",
  "payment_expires_at",
  "payment_plan",
] as const;

/** The query parameter an old tab's return URL carries. */
export const LEGACY_SESSION_QUERY_PARAM = "sessionId";

/** The query parameter of the return URL. */
export const INTENT_QUERY_PARAM = "intentId";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type StoredPaymentIntent = {
  intentId: string;
  /** ISO 8601, the intent's `expiresAt`. */
  expiresAt: string;
  /** Set once `widget.pay()` was called for it. */
  widgetOpenedAt: string | null;
};

type RawStoredPayment = {
  intentId: string | null;
  expiresAt: string | null;
  widgetOpenedAt: string | null;
};

export const isIntentId = (value: string | null): value is string =>
  value !== null && UUID_PATTERN.test(value);

/**
 * Reads what was stored. Anything that is not a well-formed intent id with a
 * valid expiry (nothing, a partial write, an entry in the old shape) is
 * `null`: the caller clears it and carries on as if nothing was stored.
 */
export const parseStoredPaymentIntent = ({
  intentId,
  expiresAt,
  widgetOpenedAt,
}: RawStoredPayment): StoredPaymentIntent | null => {
  if (!(isIntentId(intentId) && expiresAt)) {
    return null;
  }
  if (Number.isNaN(new Date(expiresAt).getTime())) {
    return null;
  }

  return { intentId, expiresAt, widgetOpenedAt };
};

/** True when the stored expiry has passed or is unknown. */
export function isPaymentSessionExpired(
  expiresAt: string | null,
  now: Date = new Date()
): boolean {
  if (!expiresAt) {
    return true;
  }

  return new Date(expiresAt) < now;
}

/** The return URL for redirect-based payment methods. */
export function buildReturnUrl(intentId: string): string {
  return `${window.location.origin}/manage-subscription?${INTENT_QUERY_PARAM}=${encodeURIComponent(intentId)}`;
}

/** Keep the payment of this intent so a page reload or a redirect can find it. */
export function storePaymentIntent(intentId: string, expiresAt: string): void {
  localStorage.setItem(INTENT_ID_KEY, intentId);
  localStorage.setItem(EXPIRES_AT_KEY, expiresAt);
}

/** Remove only what an old tab stored in the legacy shape. */
export function clearLegacyPaymentSession(): void {
  for (const key of LEGACY_STORAGE_KEYS) {
    localStorage.removeItem(key);
  }
}

/** Remove the stored payment, including what an old tab stored. */
export function clearPaymentSession(): void {
  localStorage.removeItem(INTENT_ID_KEY);
  localStorage.removeItem(EXPIRES_AT_KEY);
  localStorage.removeItem(WIDGET_OPENED_KEY);
  clearLegacyPaymentSession();
}

/**
 * Store when `widget.pay()` was called. It tells "intent created" from
 * "widget actually opened": a reload before it must not show a verifying
 * dialog for a payment nobody started.
 */
export function storeWidgetOpened(): void {
  localStorage.setItem(WIDGET_OPENED_KEY, new Date().toISOString());
}

/** The stored payment, or null when nothing usable is stored. */
export function getStoredPaymentIntent(): StoredPaymentIntent | null {
  return parseStoredPaymentIntent({
    intentId: localStorage.getItem(INTENT_ID_KEY),
    expiresAt: localStorage.getItem(EXPIRES_AT_KEY),
    widgetOpenedAt: localStorage.getItem(WIDGET_OPENED_KEY),
  });
}

/** True when an old tab left an entry in the legacy shape. */
export function hasLegacyPaymentSession(): boolean {
  return LEGACY_STORAGE_KEYS.some((key) => localStorage.getItem(key) !== null);
}
