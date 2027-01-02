import type { PaymentIntentStatusDto } from "@/client/shared/api/types";
import type {
  AnalyticsEventProps,
  CheckoutSource,
} from "@/core/analytics/events";
import { track } from "./analytics";
import { trackOnce } from "./track-once";

type CheckoutKind = AnalyticsEventProps<"checkout_started">["kind"];

const IDENTIFIER_PATTERN = /^[a-z][a-z0-9_]{0,63}$/;

/** What CloudPayments passes to `onFail` when the user closes the widget. */
export const WIDGET_CANCELLED_REASON = "User has cancelled";

/**
 * Analytics must never change a payment outcome: whatever a helper below does
 * wrong (an unexpected DTO, a failing sink), it ends here.
 */
const runSafely = (report: () => void): void => {
  try {
    report();
  } catch {
    // Swallowed on purpose: the payment flow must not see an analytics bug.
  }
};

/**
 * The `failureCode` of `payment_failed` for a poll that ended badly: the
 * intent's own code when it is an identifier, else the name of the outcome
 * (`failed`, `expired`). Never free text.
 */
export const getPollFailureCode = (
  intentFailureCode: string | null,
  outcomeName: string
): string =>
  intentFailureCode !== null && IDENTIFIER_PATTERN.test(intentFailureCode)
    ? intentFailureCode
    : outcomeName;

/** The user pressed pay: `planCode` for a subscription, `amountMinor` for a top-up. */
export const trackCheckoutStarted = (
  kind: CheckoutKind,
  source: CheckoutSource,
  details: { planCode?: string; amountMinor?: number }
): void => {
  runSafely(() => track("checkout_started", { kind, source, ...details }));
};

export const trackCheckoutWidgetOpened = (
  kind: CheckoutKind,
  source: CheckoutSource
): void => {
  runSafely(() => track("checkout_widget_opened", { kind, source }));
};

/** The widget was closed without a payment. */
export const trackCheckoutAbandoned = (
  kind: CheckoutKind,
  source: CheckoutSource
): void => {
  runSafely(() => track("checkout_abandoned", { kind, source }));
};

/**
 * The browser saw the payment succeed. Once per intent and browser (a bank app
 * may return into a new tab while the first one rechecks); the exact money
 * facts stay in `Transaction`.
 */
export const trackPaymentSucceeded = (
  kind: CheckoutKind,
  status: Pick<PaymentIntentStatusDto, "id" | "amount">,
  source: CheckoutSource
): void => {
  runSafely(() => {
    const { amountMinor, currencyCode } = status.amount;
    trackOnce(
      `payment_succeeded:${status.id}`,
      () =>
        track("payment_succeeded", {
          kind,
          source,
          amountMinor,
          currencyCode,
        }),
      { scope: "browser" }
    );
  });
};

/** A poll ended in a failure the UI shows (`failed`, `expired`). */
export const trackPollFailure = (
  kind: CheckoutKind,
  intentFailureCode: string | null,
  outcomeName: string,
  source: CheckoutSource
): void => {
  runSafely(() =>
    track("payment_failed", {
      kind,
      source,
      stage: "poll",
      failureCode: getPollFailureCode(intentFailureCode, outcomeName),
    })
  );
};

/**
 * The poll gave up before the payment was confirmed: it may still succeed
 * (late webhook), so it is not a failure. Once per intent and browser.
 */
export const trackPaymentUnconfirmed = (
  kind: CheckoutKind,
  intentId: string,
  source: CheckoutSource
): void => {
  runSafely(() =>
    trackOnce(
      `payment_unconfirmed:${intentId}`,
      () => track("payment_unconfirmed", { kind, source }),
      { scope: "browser" }
    )
  );
};

/**
 * The widget's `onFail`. CloudPayments also calls it when the user simply
 * closes the widget, which is an abandonment. The reason is free text and is
 * never sent.
 */
export const trackWidgetFailure = (
  kind: CheckoutKind,
  reason: unknown,
  source: CheckoutSource
): void => {
  runSafely(() => {
    if (reason === WIDGET_CANCELLED_REASON) {
      track("checkout_abandoned", { kind, source });
      return;
    }
    track("payment_failed", { kind, source, stage: "widget" });
  });
};
