/**
 * Recovery of a top-up after a bank app. A method that leaves the page (T-Pay,
 * SberPay, SBP) may bring the user back to a reloaded or fresh tab, where the
 * dialog's state is gone. The webhook credits the balance anyway; what is kept
 * here lets the page find the payment again and show the confirmation.
 *
 * The keys are the top-up's own: the subscription's `payment_intent_*` keys
 * belong to another flow.
 */
import { isIntentId } from "@/app/(auth)/manage-subscription/utils/payment-utils";

const INTENT_ID_KEY = "topup_intent_id";
const EXPIRES_AT_KEY = "topup_intent_expires_at";
const AMOUNT_KEY = "topup_intent_amount";
/** The intent the account no longer reminds about, for good. */
const QUIET_KEY = "topup_intent_quiet";
/** The same, until the page turns out to have been left (a bank app). */
const PROVISIONAL_QUIET_KEY = "topup_intent_quiet_provisional";

/**
 * An intent expires 30 minutes after it is made, and the `pay` notification
 * still credits an expired one (a bank app may take a while), so an entry is
 * followed a little past `expiresAt`. Not for hours: an old entry is noise.
 */
export const TOPUP_RECOVERY_GRACE_MS = 15 * 60 * 1000;

export type StoredTopup = {
  intentId: string;
  /** ISO 8601, the intent's `expiresAt`. */
  expiresAt: string;
  /** What the user typed, in major units. */
  amountMajor: number;
};

type RawStoredTopup = {
  intentId: string | null;
  expiresAt: string | null;
  amount: string | null;
};

export type TopupRecoveryDecision =
  | { action: "ignore" }
  | { action: "discard" }
  | { action: "follow"; entry: StoredTopup };

/** The entry, or null for anything malformed. */
export const parseStoredTopup = (raw: RawStoredTopup): StoredTopup | null => {
  if (!isIntentId(raw.intentId) || raw.expiresAt === null) {
    return null;
  }
  if (Number.isNaN(new Date(raw.expiresAt).getTime())) {
    return null;
  }
  const amountMajor = Number(raw.amount);
  if (
    raw.amount === null ||
    !Number.isFinite(amountMajor) ||
    amountMajor <= 0
  ) {
    return null;
  }

  return { intentId: raw.intentId, expiresAt: raw.expiresAt, amountMajor };
};

/** Nothing stored: ignore; past its grace: discard; otherwise follow it. */
export const decideTopupRecovery = ({
  stored,
  now,
}: {
  stored: StoredTopup | null;
  now: Date;
}): TopupRecoveryDecision => {
  if (stored === null) {
    return { action: "ignore" };
  }
  const lastMoment =
    new Date(stored.expiresAt).getTime() + TOPUP_RECOVERY_GRACE_MS;

  return now.getTime() > lastMoment
    ? { action: "discard" }
    : { action: "follow", entry: stored };
};

// Storage may throw (private mode, disabled storage): that is "nothing
// stored", never an exception into the dialog.

const readItem = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

const removeAll = (): void => {
  try {
    localStorage.removeItem(INTENT_ID_KEY);
    localStorage.removeItem(EXPIRES_AT_KEY);
    localStorage.removeItem(AMOUNT_KEY);
    localStorage.removeItem(QUIET_KEY);
    localStorage.removeItem(PROVISIONAL_QUIET_KEY);
  } catch {
    // Nothing to clean when storage is unavailable.
  }
};

/** Keep the payment so a reload or a new tab can find it. */
export const storeTopup = (entry: StoredTopup): void => {
  try {
    localStorage.removeItem(QUIET_KEY);
    localStorage.removeItem(PROVISIONAL_QUIET_KEY);
    localStorage.setItem(INTENT_ID_KEY, entry.intentId);
    localStorage.setItem(EXPIRES_AT_KEY, entry.expiresAt);
    localStorage.setItem(AMOUNT_KEY, String(entry.amountMajor));
  } catch {
    // Without storage there is no recovery; the dialog works as before.
  }
};

export const getStoredTopup = (): StoredTopup | null =>
  parseStoredTopup({
    intentId: readItem(INTENT_ID_KEY),
    expiresAt: readItem(EXPIRES_AT_KEY),
    amount: readItem(AMOUNT_KEY),
  });

/** Clear the entry whatever it holds. */
export const clearStoredTopup = removeAll;

/**
 * Clear the entry only if it is the one of `intentId`: a payment that ended
 * must not erase the entry of a newer one made meanwhile (here or in another tab).
 */
export const clearStoredTopupOf = (intentId: string): void => {
  if (readItem(INTENT_ID_KEY) === intentId) {
    removeAll();
  }
};

/**
 * Takes the stored payment to report its success: clears the entry and answers
 * true only if it still is `intentId`'s, so that one success is shown once.
 * Call it in the same synchronous step that shows the success.
 */
export const claimStoredTopup = (intentId: string): boolean => {
  if (readItem(INTENT_ID_KEY) !== intentId) {
    return false;
  }
  removeAll();

  return true;
};

const writeQuiet = (key: string, intentId: string): void => {
  if (readItem(INTENT_ID_KEY) !== intentId) {
    return;
  }
  try {
    localStorage.setItem(key, intentId);
  } catch {
    // Storage that cannot be written keeps nothing to remind about for long.
  }
};

/**
 * Stop reminding about `intentId` for good, if it is the stored payment. Only
 * the reminder: the payment is still followed until it is credited.
 */
export const muteStoredTopupOf = (intentId: string): void =>
  writeQuiet(QUIET_KEY, intentId);

/** The same, but `liftProvisionalMuteOf` may take it back. */
export const muteStoredTopupProvisionallyOf = (intentId: string): void =>
  writeQuiet(PROVISIONAL_QUIET_KEY, intentId);

/** Takes back a provisional mute; a permanent one stays. */
export const liftProvisionalMuteOf = (intentId: string): void => {
  if (readItem(PROVISIONAL_QUIET_KEY) !== intentId) {
    return;
  }
  try {
    localStorage.removeItem(PROVISIONAL_QUIET_KEY);
  } catch {
    // Storage that cannot be written holds no mute we could have set.
  }
};

export const isTopupMuted = (intentId: string): boolean =>
  readItem(QUIET_KEY) === intentId ||
  readItem(PROVISIONAL_QUIET_KEY) === intentId;

/** `intentId` is still the stored payment, within its grace and not muted. */
export const isTopupToRemind = (intentId: string, now: Date): boolean => {
  const decision = decideTopupRecovery({ stored: getStoredTopup(), now });

  return (
    decision.action === "follow" &&
    decision.entry.intentId === intentId &&
    !isTopupMuted(intentId)
  );
};
