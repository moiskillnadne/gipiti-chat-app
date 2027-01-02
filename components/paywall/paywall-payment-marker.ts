/**
 * What the browser keeps about a payment started in the window: enough to
 * mount the payment flows again after a reload, and to show an unconfirmed
 * payment again instead of a live pay button. The flows keep their own
 * entries for recovery; this one belongs to the window.
 */

const KEY_PREFIX = "gipiti:paywall-payment:";

/** An intent lives 30 minutes and may be credited a little after that. */
export const PAYMENT_MARKER_LIFETIME_MS = 45 * 60 * 1000;

export type PaywallPaymentKind = "subscription" | "topup";

export type PaywallPaymentMarker = {
  kind: PaywallPaymentKind;
  expiresAt: number;
  /** Set once the payment is shown as «not confirmed yet». */
  unconfirmedIntentId?: string;
};

const parseMarker = (raw: string): PaywallPaymentMarker | null => {
  try {
    const value: Partial<PaywallPaymentMarker> | null = JSON.parse(raw);
    if (
      (value?.kind !== "subscription" && value?.kind !== "topup") ||
      typeof value.expiresAt !== "number"
    ) {
      return null;
    }

    return value as PaywallPaymentMarker;
  } catch {
    return null;
  }
};

// Storage may throw (private mode, disabled storage): that is "nothing kept".

export const readPaymentMarker = (
  userId: string,
  now: number = Date.now()
): PaywallPaymentMarker | null => {
  try {
    const raw = window.localStorage.getItem(`${KEY_PREFIX}${userId}`);
    const marker = raw ? parseMarker(raw) : null;

    return marker && marker.expiresAt > now ? marker : null;
  } catch {
    return null;
  }
};

export const writePaymentMarker = (
  userId: string,
  marker: PaywallPaymentMarker
): void => {
  try {
    window.localStorage.setItem(
      `${KEY_PREFIX}${userId}`,
      JSON.stringify(marker)
    );
  } catch {
    // Without storage there is no recovery after a reload.
  }
};

export const clearPaymentMarker = (userId: string): void => {
  try {
    window.localStorage.removeItem(`${KEY_PREFIX}${userId}`);
  } catch {
    // Nothing to clear when storage is unavailable.
  }
};
