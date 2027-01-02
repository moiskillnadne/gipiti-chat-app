import type { PaymentStatus } from "@/lib/types";
import {
  INTENT_QUERY_PARAM,
  isPaymentSessionExpired,
  LEGACY_SESSION_QUERY_PARAM,
  type StoredPaymentIntent,
} from "./payment-utils";

export type RecoveryDecision =
  /** Not followed; whatever is stored stays (it may be another tab's live payment). */
  | { action: "ignore" }
  /** Not followed, and the stored entry is dead: the caller removes it. */
  | { action: "discard" }
  | { action: "resume"; intent: StoredPaymentIntent };

type DecideRecoveryInput = {
  /** `window.location.search` */
  search: string;
  stored: StoredPaymentIntent | null;
  now?: Date;
};

/**
 * Whether a payment started earlier is to be followed again when the page
 * opens or the tab comes back (after a reload or a redirect from a bank).
 *
 * Only a payment this browser stored counts: a return URL alone (another
 * browser, a pasted link) has no expiry. A URL in the old shape
 * (`?sessionId=`), a URL naming another intent than the stored one, and an
 * entry whose widget was not opened yet (another tab may be about to open
 * it) are `ignore`: nothing is removed, because the entry may be live in
 * another tab. Only an expired entry is `discard`.
 */
export const decideRecovery = ({
  search,
  stored,
  now = new Date(),
}: DecideRecoveryInput): RecoveryDecision => {
  const params = new URLSearchParams(search);
  if (params.has(LEGACY_SESSION_QUERY_PARAM) || stored === null) {
    return { action: "ignore" };
  }
  const intentIdInUrl = params.get(INTENT_QUERY_PARAM);
  if (intentIdInUrl !== null && intentIdInUrl !== stored.intentId) {
    return { action: "ignore" };
  }
  if (isPaymentSessionExpired(stored.expiresAt, now)) {
    return { action: "discard" };
  }
  if (stored.widgetOpenedAt === null) {
    return { action: "ignore" };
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

/** When recovery looks: once after the page mounts, or as the tab returns. */
export type RecoveryTrigger = "mount" | "visibility";

/** What recovery does with the status of the stored payment. */
export type StoredStatusAction =
  /** Shows nothing and keeps the entry until it expires. */
  | "wait"
  /** Says the payment was declined and keeps the entry. */
  | "report_declined"
  | "follow";

/** What this browser and this screen know about the stored payment. */
type StoredPaymentFacts = {
  /** The widget reported it as paid, in this tab or another. */
  isReportedPaid?: boolean;
  /** This screen says right now that a payment was declined. */
  isShowingDeclined?: boolean;
  /** The user has already closed the screen that said so. */
  isDeclineDismissed?: boolean;
};

/**
 * A payment the widget reported as paid is followed after a reload, and also
 * when the tab returns to a screen that still says declined, so that it ends as
 * succeeded or unconfirmed. Otherwise:
 * `failed` is not final: another attempt in the same widget, or in a bank app,
 * may still succeed, so the tab coming back stays silent. After a reload the
 * widget is gone, and the person is told once what happened to the card.
 */
export const decideStoredStatus = (
  status: string,
  trigger: RecoveryTrigger,
  {
    isReportedPaid = false,
    isShowingDeclined = false,
    isDeclineDismissed = false,
  }: StoredPaymentFacts = {}
): StoredStatusAction => {
  if (isReportedPaid && (trigger === "mount" || isShowingDeclined)) {
    return "follow";
  }
  if (status === "failed") {
    return trigger === "mount" && !isDeclineDismissed
      ? "report_declined"
      : "wait";
  }

  return status === "pending" ? "wait" : "follow";
};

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
