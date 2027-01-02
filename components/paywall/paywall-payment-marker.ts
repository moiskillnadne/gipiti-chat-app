/**
 * What the browser keeps about a payment started in the window, shared by its
 * tabs: enough to mount the payment flows again after a reload, and to show a
 * reported payment that is not confirmed yet instead of a live pay button. The
 * flows keep their own entries for recovery; this one belongs to the window.
 */

const KEY_PREFIX = "gipiti:paywall-payment:";

/** An intent lives 30 minutes and may be credited a little after that. */
export const PAYMENT_MARKER_LIFETIME_MS = 45 * 60 * 1000;

export type PaywallPaymentKind = "subscription" | "topup";

export type PaywallPaymentMarker = {
  kind: PaywallPaymentKind;
  expiresAt: number;
  /**
   * Set from the moment the widget reports the payment until it is settled:
   * no other payment may be made meanwhile.
   */
  intentId?: string;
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

const writeMarker = (userId: string, marker: PaywallPaymentMarker): void => {
  try {
    window.localStorage.setItem(
      `${KEY_PREFIX}${userId}`,
      JSON.stringify(marker)
    );
  } catch {
    // Without storage there is no recovery after a reload.
  }
};

/** A checkout begins. A reported payment already held stays. */
export const markPaymentStarted = (
  userId: string,
  kind: PaywallPaymentKind,
  now: number = Date.now()
): void => {
  if (readPaymentMarker(userId, now)?.intentId) {
    return;
  }
  writeMarker(userId, { kind, expiresAt: now + PAYMENT_MARKER_LIFETIME_MS });
};

/** The widget reported this payment: hold every other one off until it ends. */
export const holdPayment = (
  userId: string,
  kind: PaywallPaymentKind,
  intentId: string,
  now: number = Date.now()
): void => {
  const marker = readPaymentMarker(userId, now);
  writeMarker(userId, {
    kind,
    intentId,
    // The same payment shown again does not live longer for it.
    expiresAt:
      marker?.intentId === intentId
        ? marker.expiresAt
        : now + PAYMENT_MARKER_LIFETIME_MS,
  });
};

/**
 * Drops the marker. A reported payment is dropped only by whoever saw that one
 * settle (`settledIntentId`).
 */
export const clearPaymentMarker = (
  userId: string,
  settledIntentId?: string
): void => {
  const heldIntentId = readPaymentMarker(userId)?.intentId;
  if (heldIntentId && heldIntentId !== settledIntentId) {
    return;
  }
  try {
    window.localStorage.removeItem(`${KEY_PREFIX}${userId}`);
  } catch {
    // Nothing to clear when storage is unavailable.
  }
};

/** A reported payment nobody has seen settle. */
export type HeldPayment = { intentId: string; kind: PaywallPaymentKind };

/** The payment a stored value holds, as a `storage` event carries it. */
export const readHeldValue = (raw: string | null): HeldPayment | null => {
  const marker = raw === null ? null : parseMarker(raw);

  return marker?.intentId
    ? { intentId: marker.intentId, kind: marker.kind }
    : null;
};

/**
 * The payment a tab was showing and the marker holds no longer (settled,
 * replaced or run out): how it ended has to be asked.
 */
export const findReleasedHold = <Shown extends HeldPayment>(
  shown: Shown | null,
  heldIntentId: string | undefined
): Shown | null => (shown && shown.intentId !== heldIntentId ? shown : null);

/** What is still unanswered once `settledIntentId` is known to be over. */
export const dropSettledHold = <Released extends HeldPayment>(
  released: Released | null,
  settledIntentId: string | undefined
): Released | null =>
  released?.intentId === settledIntentId ? null : released;

/** Another tab may write the marker: tells when it did. */
export const isPaymentMarkerKey = (
  userId: string,
  key: string | null
): boolean => key === null || key === `${KEY_PREFIX}${userId}`;
