"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  trackCheckoutAbandoned,
  trackCheckoutStarted,
  trackCheckoutWidgetOpened,
  trackPaymentSucceeded,
  trackWidgetFailure,
  WIDGET_CANCELLED_REASON,
} from "@/client/shared/analytics/track-payment";
import { isAbortError } from "@/client/shared/api/errors";
import { getPaymentIntentErrorMessage } from "@/client/shared/api/payment-error-message";
import {
  createIdempotencyKey,
  fetchPaymentIntentStatus,
  getRateLimitWaitMs,
  PAYMENT_POLL_INTERVAL_MS,
  startPaymentIntent,
} from "@/client/shared/api/payment-intent";
import type { CheckoutSource } from "@/core/analytics/events";
import { majorToMinorUnits } from "@/lib/billing/money";
import { clientLog } from "@/lib/client-logger";
import { useTranslations } from "@/lib/i18n/translate";
import { loadCloudPaymentsScript } from "@/lib/payments/cloudpayments-widget";
import { openPaymentWidget } from "@/lib/payments/open-payment-widget";
import { createFlowGuard } from "./flow-guard";
import type { RecoveredTopup } from "./run-topup-recovery-check";
import {
  checkStatusOnce,
  endOfPolling,
  type PollResult,
  readStatusResponse,
  stageFromPollResult,
  type TopupStage,
  unconfirmedStage,
} from "./top-up-poll-outcome";
import {
  clearStoredTopupOf,
  muteStoredTopupOf,
  storeTopup,
} from "./top-up-recovery";
import { type TopupAmount, useTopupAmount } from "./use-topup-amount";
import { useTopupBonus } from "./use-topup-bonus";

const MAX_POLL_ATTEMPTS = 60;

export type UseTopupFlowOptions = {
  /** The screen that takes the payment. */
  source: CheckoutSource;
  /** The screen is shown to the user. */
  isOpen: boolean;
  /** Lower bound in MAJOR units; lowered for testers (matches the server). */
  minAmountMajor: number;
  /** The exponent of the balance's currency (2 for RUB), to send the amount in minor units. */
  minorUnits: number;
  /** The amount the screen starts with, in MAJOR units. */
  defaultAmountMajor: number;
  /** The top-up widget also offers SBP, T-Pay and SberPay. */
  hasAlternativePaymentMethods: boolean;
  /** The next payment still earns the invited friend's bonus. */
  hasFirstPaymentBonus: boolean;
  /** A payment found after a bank app: the flow starts on its success stage. */
  recoveredTopup?: RecoveredTopup | null;
  /**
   * Off: a widget the user only closed goes back to the amount stage instead
   * of being reported as a declined payment.
   */
  isCancelDeclined?: boolean;
  /** The balance may have changed: the caller reads it again. */
  onBalanceChanged: () => void;
};

/**
 * What «Не ждать» did. `abandoned`: the widget had reported no payment, so
 * there is nothing to confirm and the caller closes its screen.
 */
export type StopWaitingResult = "abandoned" | "unconfirmed";

export type TopupFlow = {
  amount: TopupAmount;
  stage: TopupStage;
  submitError: string | null;
  /** What a top-up of the amount on screen would earn; 0 for none. */
  bonusQuoteMinor: number;
  /** What was promised for the payment being followed. */
  bonusPromisedMinor: number;
  submit: () => Promise<void>;
  /** From the declined screen back to the amount. */
  retry: () => void;
  stopWaiting: () => StopWaitingResult;
  recheck: () => Promise<void>;
  /** The screen is closed: drop the flow. The stored payment is kept. */
  reset: () => void;
};

const delay = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true }
    );
  });

/**
 * The whole top-up payment of one screen: the intent, the CloudPayments widget,
 * the wait for the confirmation and its outcome. The screen only draws `stage`.
 */
export const useTopupFlow = ({
  source,
  isOpen,
  minAmountMajor,
  minorUnits,
  defaultAmountMajor,
  hasAlternativePaymentMethods,
  hasFirstPaymentBonus,
  recoveredTopup = null,
  isCancelDeclined = true,
  onBalanceChanged,
}: UseTopupFlowOptions): TopupFlow => {
  const t = useTranslations("auth.subscription.balance.topup");
  const tErrors = useTranslations("errors");

  const amount = useTopupAmount(defaultAmountMajor, minAmountMajor);
  const [flowStage, setStage] = useState<TopupStage>({
    name: "amount",
    isSubmitting: false,
  });
  // A recovered payment replaces the untouched amount screen only.
  const stage: TopupStage =
    recoveredTopup && flowStage.name === "amount"
      ? { name: "success", ...recoveredTopup }
      : flowStage;
  const bonus = useTopupBonus({
    isOffered: hasFirstPaymentBonus,
    isPaid: stage.name === "success",
  });
  const [submitError, setSubmitError] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  // Set once the widget outcome is known (success polling started or failed).
  // Prevents onComplete — which also fires after success/fail — from
  // downgrading the stage back to "amount".
  const resolvedRef = useRef(false);
  // Intent id of the payment flow the screen currently shows. Widget and
  // polling callbacks of an abandoned flow (screen closed, «Не ждать» before
  // the widget answered, «Попробовать снова») compare against it and stop.
  const flowIntentIdRef = useRef<string | null>(null);

  // Tells a submit still waiting for the create call from one the user
  // abandoned (closed the screen, reset): the latter must not open the widget.
  const flowGuardRef = useRef(createFlowGuard());
  // True from the effect cleanup to the next setup. React may run both on a
  // screen that stays (Fast Refresh), so leaving is not a cancelled flow.
  const isLeftRef = useRef(false);
  /** The token of the submit whose intent is being made. */
  const pendingSubmitRef = useRef<number | null>(null);

  const balanceChangedRef = useRef(onBalanceChanged);
  balanceChangedRef.current = onBalanceChanged;

  const stopPolling = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
  }, []);

  const abandonFlow = useCallback(() => {
    flowGuardRef.current.cancel();
    stopPolling();
    flowIntentIdRef.current = null;
    resolvedRef.current = false;
  }, [stopPolling]);

  // A screen that is gone opens no widget and follows no payment.
  useEffect(() => {
    isLeftRef.current = false;

    return () => {
      isLeftRef.current = true;
      stopPolling();
    };
  }, [stopPolling]);

  // A payment finished in a widget the screen no longer follows is credited
  // by the webhook alone: read the balance again whenever the screen opens.
  useEffect(() => {
    if (isOpen) {
      balanceChangedRef.current();
    }
  }, [isOpen]);

  const reset = useCallback(() => {
    abandonFlow();
    setSubmitError(null);
    setStage({ name: "amount", isSubmitting: false });
    amount.set(defaultAmountMajor);
    bonus.forget();
  }, [abandonFlow, amount, bonus, defaultAmountMajor]);

  const applyPollResult = useCallback(
    (result: PollResult, intentId: string, amountMajor: number) => {
      if (flowIntentIdRef.current !== intentId) {
        return;
      }
      if (result.kind === "succeeded") {
        balanceChangedRef.current();
      }
      const nextStage = stageFromPollResult(result, { intentId, amountMajor });
      if (nextStage) {
        if (nextStage.name === "success") {
          clearStoredTopupOf(intentId);
        }
        setStage(nextStage);
      }
    },
    []
  );

  const pollStatus = useCallback(
    async (paymentIntentId: string, amountMajor: number) => {
      stopPolling();
      const controller = new AbortController();
      abortRef.current = controller;
      const { signal } = controller;
      let hasReachedServer = false;

      for (let attempt = 0; attempt < MAX_POLL_ATTEMPTS; attempt++) {
        if (signal.aborted) {
          return;
        }

        try {
          const data = await fetchPaymentIntentStatus(paymentIntentId, signal);
          hasReachedServer = true;
          // Reset or reopened while the answer came: drop the result.
          if (signal.aborted) {
            return;
          }
          const result = readStatusResponse(data);
          if (result?.kind === "succeeded") {
            trackPaymentSucceeded("topup", data, source);
          }

          if (result) {
            applyPollResult(result, paymentIntentId, amountMajor);
            return;
          }
        } catch (error) {
          // A failed request is retried; if none succeeds the user sees
          // the "could not reach the server" screen.
          if (signal.aborted || isAbortError(error)) {
            return;
          }
          const rateLimitWaitMs = getRateLimitWaitMs(error);
          if (rateLimitWaitMs !== null) {
            // The server answered, so it is reachable; wait as long as it asks.
            hasReachedServer = true;
            await delay(rateLimitWaitMs, signal);
            continue;
          }
        }

        await delay(PAYMENT_POLL_INTERVAL_MS, signal);
      }

      applyPollResult(
        endOfPolling({ isAborted: signal.aborted, hasReachedServer }),
        paymentIntentId,
        amountMajor
      );
    },
    [applyPollResult, stopPolling, source]
  );

  const submit = useCallback(async () => {
    const pending = pendingSubmitRef.current;
    const isAlreadySubmitting =
      pending !== null && flowGuardRef.current.isCurrent(pending);
    if (!amount.isValid || isAlreadySubmitting) {
      return;
    }

    trackCheckoutStarted("topup", source, {
      amountMinor: majorToMinorUnits(amount.value, minorUnits),
    });
    setSubmitError(null);
    bonus.promise(amount.value);
    setStage({ name: "amount", isSubmitting: true });
    const flowToken = flowGuardRef.current.begin();
    pendingSubmitRef.current = flowToken;

    try {
      // The script first: a page that cannot load it makes no intent.
      await loadCloudPaymentsScript();

      const amountMajor = amount.value;
      // One key per submit; a retry of a lost answer reuses it (inside).
      const intent = await startPaymentIntent(
        {
          kind: "topup",
          amountMinor: majorToMinorUnits(amountMajor, minorUnits),
        },
        createIdempotencyKey()
      );

      // Closed, reset or left while the intent was being made: nothing is
      // opened. The intent expires by itself.
      if (isLeftRef.current || !flowGuardRef.current.isCurrent(flowToken)) {
        return;
      }

      resolvedRef.current = false;
      flowIntentIdRef.current = intent.id;
      const isCurrentFlow = (): boolean =>
        !isLeftRef.current && flowIntentIdRef.current === intent.id;

      // What this widget has reported: closing it undoes neither.
      let isPaid = false;
      let isDeclined = false;

      openPaymentWidget({
        cloudpayments: intent.cloudpayments,
        hasAlternativeMethods: hasAlternativePaymentMethods,
        callbacks: {
          // Any word from the widget mutes the account's reminder: it is
          // only for a page that never heard back. After a success it must not
          // invite to pay again; a decline or a close has been seen.
          onSuccess: () => {
            muteStoredTopupOf(intent.id);
            if (!isCurrentFlow()) {
              // Paid in a widget the screen stopped following: the webhook
              // credits it; read the new balance.
              balanceChangedRef.current();
              return;
            }
            isPaid = true;
            resolvedRef.current = true;
            // Should the widget report success after an earlier onFail, do not
            // leave the declined screen up: show the waiting screen again.
            setStage({
              name: "processing",
              intentId: intent.id,
              amountMajor,
            });
            pollStatus(intent.id, amountMajor).catch(() => {
              if (!isCurrentFlow()) {
                return;
              }
              setStage(
                unconfirmedStage(
                  { intentId: intent.id, amountMajor },
                  "unreachable"
                )
              );
            });
          },
          onFail: (reason) => {
            // The widget itself reports a declined charge.
            muteStoredTopupOf(intent.id);
            if (!isCurrentFlow()) {
              return;
            }
            trackWidgetFailure("topup", reason, source);
            // A payment reported as paid is never taken back.
            if (isPaid) {
              return;
            }
            resolvedRef.current = true;
            if (reason === WIDGET_CANCELLED_REASON && !isCancelDeclined) {
              // Only closed. The flow stays current, so a later `onSuccess`
              // is still followed.
              if (!isDeclined) {
                setStage({ name: "amount", isSubmitting: false });
              }
              return;
            }
            isDeclined = true;
            // The entry stays: the user may pick another method in the same
            // widget and leave for a bank app.
            setStage({ name: "declined", amountMajor });
          },
          onComplete: (paymentResult) => {
            muteStoredTopupOf(intent.id);
            // The user closed the widget without paying — return to the
            // amount stage. The pending intent expires server-side.
            if (
              isCurrentFlow() &&
              !(paymentResult?.success || resolvedRef.current)
            ) {
              trackCheckoutAbandoned("topup", source);
              setStage({ name: "amount", isSubmitting: false });
            }
          },
        },
      });

      trackCheckoutWidgetOpened("topup", source);

      // The widget is open: a reload or a bank app's new tab can find it again.
      storeTopup({
        intentId: intent.id,
        expiresAt: intent.expiresAt,
        amountMajor,
      });

      setStage({
        name: "processing",
        intentId: intent.id,
        amountMajor,
      });
    } catch (error) {
      if (isLeftRef.current || !flowGuardRef.current.isCurrent(flowToken)) {
        return;
      }
      clientLog.error("[TopUp] Could not start a top-up payment", {
        message: error instanceof Error ? error.name : "unknown",
      });
      const message = getPaymentIntentErrorMessage(error);
      setSubmitError(
        message ? tErrors(message.key, message.values) : t("createError")
      );
      setStage({ name: "amount", isSubmitting: false });
    } finally {
      if (pendingSubmitRef.current === flowToken) {
        pendingSubmitRef.current = null;
      }
    }
  }, [
    source,
    amount,
    bonus,
    minorUnits,
    hasAlternativePaymentMethods,
    isCancelDeclined,
    t,
    tErrors,
    pollStatus,
  ]);

  const retry = useCallback(() => {
    abandonFlow();
    setStage({ name: "amount", isSubmitting: false });
  }, [abandonFlow]);

  /**
   * Once the widget has reported a payment, stopping the wait must not look
   * like a cancellation: show the "not confirmed yet" guidance.
   */
  const stopWaiting = useCallback((): StopWaitingResult => {
    if (!(stage.name === "processing" && resolvedRef.current)) {
      return "abandoned";
    }
    stopPolling();
    setStage(unconfirmedStage(stage, "stoppedWaiting"));

    return "unconfirmed";
  }, [stage, stopPolling]);

  const recheck = useCallback(async () => {
    if (stage.name !== "unconfirmed") {
      return;
    }
    stopPolling();
    const controller = new AbortController();
    abortRef.current = controller;
    setStage({ ...stage, isChecking: true });
    // The balance behind the screen may have changed meanwhile.
    balanceChangedRef.current();
    const result = await checkStatusOnce(
      stage.intentId,
      source,
      controller.signal
    );
    // Closed while checking: the flow has already been reset.
    if (controller.signal.aborted) {
      return;
    }
    if (result.kind === "unconfirmed") {
      setStage(unconfirmedStage(stage, result.cause, true));
      return;
    }
    applyPollResult(result, stage.intentId, stage.amountMajor);
  }, [stage, source, applyPollResult, stopPolling]);

  return {
    amount,
    stage,
    submitError,
    bonusQuoteMinor: amount.isValid ? bonus.quoteMinor(amount.value) : 0,
    bonusPromisedMinor: bonus.promisedMinor,
    submit,
    retry,
    stopWaiting,
    recheck,
    reset,
  };
};
