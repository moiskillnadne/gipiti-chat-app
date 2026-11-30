import type { PaymentStatus } from "@/lib/types";
import {
  INTENT_QUERY_PARAM,
  isPaymentSessionExpired,
  LEGACY_SESSION_QUERY_PARAM,
  type StoredPaymentIntent,
} from "./payment-utils";

export type RecoveryDecision =
  | { action: "ignore" }
  | { action: "resume"; intent: StoredPaymentIntent };

type DecideRecoveryInput = {
  /** `window.location.search` */
  search: string;
  stored: StoredPaymentIntent | null;
  now?: Date;
};

const IGNORE: RecoveryDecision = { action: "ignore" };

/**
 * Whether a payment started earlier is to be followed again when the page
 * opens (after a reload or a redirect back from a bank). `ignore` means the
 * caller clears whatever is stored.
 *
 * Only a payment this browser stored counts: a return URL alone (another
 * browser, a pasted link) has no expiry and no proof the widget was opened.
 * A URL in the old shape (`?sessionId=`) or a different intent than the
 * stored one is never followed.
 */
export const decideRecovery = ({
  search,
  stored,
  now = new Date(),
}: DecideRecoveryInput): RecoveryDecision => {
  const params = new URLSearchParams(search);
  if (params.has(LEGACY_SESSION_QUERY_PARAM) || stored === null) {
    return IGNORE;
  }
  const intentIdInUrl = params.get(INTENT_QUERY_PARAM);
  if (intentIdInUrl !== null && intentIdInUrl !== stored.intentId) {
    return IGNORE;
  }
  if (isPaymentSessionExpired(stored.expiresAt, now)) {
    return IGNORE;
  }
  // Reloaded before `widget.pay()` ran: the payment was never started.
  if (stored.widgetOpenedAt === null) {
    return IGNORE;
  }

  return { action: "resume", intent: stored };
};

const KNOWN_STATUSES: ReadonlySet<string> = new Set<PaymentStatus>([
  "pending",
  "processing",
  "verifying",
  "activating",
  "succeeded",
  "failed",
  "expired",
]);

/** The status as the UI knows it, or null for one a newer server may send. */
export const readPaymentStatus = (status: string): PaymentStatus | null =>
  KNOWN_STATUSES.has(status) ? (status as PaymentStatus) : null;

/** Keys of `auth.subscription` for why a payment failed. */
export type PaymentFailureTextKey =
  | "failure.declined"
  | "failure.amountMismatch"
  | "error";

/** Which text says why a subscription payment failed; the generic one when unknown. */
export const getPaymentFailureTextKey = (
  failureCode: string | null
): PaymentFailureTextKey => {
  if (failureCode === "declined") {
    return "failure.declined";
  }
  if (failureCode === "amount_mismatch") {
    return "failure.amountMismatch";
  }

  return "error";
};
