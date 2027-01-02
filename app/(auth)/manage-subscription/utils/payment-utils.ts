/**
 * Redirect recovery of a subscription payment. Methods that leave the page
 * (T-Pay, SberPay) bring the user back to `/manage-subscription?intentId=…`,
 * and the page finds the payment again through what is kept here.
 */

const INTENT_ID_KEY = "payment_intent_id";
const EXPIRES_AT_KEY = "payment_intent_expires_at";
const WIDGET_OPENED_KEY = "payment_widget_opened";
const PAID_INTENT_ID_KEY = "payment_paid_intent_id";
const DISMISSED_INTENT_ID_KEY = "payment_dismissed_intent_id";

/**
 * What an old tab (before the payments moved to `/api/v1`) keeps, keyed by the
 * session id of the legacy intent. A tab still running the old code may be
 * polling that payment right now, so these are never followed and are removed
 * only once their own expiry has passed (`removeStaleLegacyPaymentSession`).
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
  // A new intent never inherits the widget flag of the previous one.
  localStorage.removeItem(WIDGET_OPENED_KEY);
  localStorage.setItem(INTENT_ID_KEY, intentId);
  localStorage.setItem(EXPIRES_AT_KEY, expiresAt);
}

/** Remove the stored payment (the legacy keys are not touched). */
export function clearPaymentSession(): void {
  localStorage.removeItem(INTENT_ID_KEY);
  localStorage.removeItem(EXPIRES_AT_KEY);
  localStorage.removeItem(WIDGET_OPENED_KEY);
  localStorage.removeItem(PAID_INTENT_ID_KEY);
  localStorage.removeItem(DISMISSED_INTENT_ID_KEY);
}

/** The widget reported this intent as paid. */
export function markStoredPaymentPaid(intentId: string): void {
  localStorage.setItem(PAID_INTENT_ID_KEY, intentId);
}

/** True when the widget reported this intent as paid, before a reload too. */
export function isStoredPaymentReportedPaid(intentId: string): boolean {
  return localStorage.getItem(PAID_INTENT_ID_KEY) === intentId;
}

/** The user has seen this intent's decline and closed the screen. */
export function markStoredDeclineDismissed(intentId: string): void {
  localStorage.setItem(DISMISSED_INTENT_ID_KEY, intentId);
}

export function isStoredDeclineDismissed(intentId: string): boolean {
  return localStorage.getItem(DISMISSED_INTENT_ID_KEY) === intentId;
}

/**
 * Remove the stored payment only if it is the one of `intentId`: a payment
 * that ended must not erase the entry of a newer one made meanwhile (by this
 * tab or another).
 */
export function clearStoredPaymentOf(intentId: string): void {
  if (localStorage.getItem(INTENT_ID_KEY) === intentId) {
    clearPaymentSession();
  }
}

/** True for a legacy entry whose expiry is in the past or cannot be read. */
export const isLegacyEntryStale = (
  expiresAt: string | null,
  now: Date = new Date()
): boolean => {
  if (expiresAt === null) {
    return true;
  }
  const expiry = new Date(expiresAt).getTime();

  return Number.isNaN(expiry) || expiry < now.getTime();
};

/**
 * Remove the legacy entry of an old tab once it is stale. While its expiry is
 * in the future it is left alone: that tab may still be following the payment.
 */
export function removeStaleLegacyPaymentSession(now: Date = new Date()): void {
  const hasLegacyEntry = LEGACY_STORAGE_KEYS.some(
    (key) => localStorage.getItem(key) !== null
  );
  if (
    !hasLegacyEntry ||
    !isLegacyEntryStale(localStorage.getItem("payment_expires_at"), now)
  ) {
    return;
  }
  for (const key of LEGACY_STORAGE_KEYS) {
    localStorage.removeItem(key);
  }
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
