/** How long an intent can be paid: the check webhook refuses it after this. */
export const PAYMENT_INTENT_TTL_MS = 30 * 60 * 1000;

/**
 * A replay answers with the intent only this long after it was made. A
 * `pending` intent is not an uncharged one (the row stays `pending` until the
 * pay webhook lands), so handing its widget payload back later could let a
 * second charge go against the same session. The key is for a lost answer,
 * not for resuming a checkout.
 */
export const REPLAY_WINDOW_MS = 120 * 1000;

/** At most this many intents with an idempotency key per user and window. */
export const MAX_KEYED_INTENTS_PER_WINDOW = 20;

/** The rolling window of `MAX_KEYED_INTENTS_PER_WINDOW`. */
export const KEYED_INTENT_WINDOW_MS = 60 * 60 * 1000;

export const IDEMPOTENCY_KEY_MIN_LENGTH = 16;
export const IDEMPOTENCY_KEY_MAX_LENGTH = 128;

const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9_-]+$/;

/** 16 to 128 characters of `A-Z a-z 0-9 _ -`. */
export const isValidIdempotencyKey = (key: string): boolean =>
  key.length >= IDEMPOTENCY_KEY_MIN_LENGTH &&
  key.length <= IDEMPOTENCY_KEY_MAX_LENGTH &&
  IDEMPOTENCY_KEY_PATTERN.test(key);

/** The scheme the widget is opened with, and the skin it is shown in. */
export const WIDGET_SCHEME = "charge";
export const WIDGET_SKIN = "classic";

export const PAYMENT_PROVIDER = "cloudpayments";
