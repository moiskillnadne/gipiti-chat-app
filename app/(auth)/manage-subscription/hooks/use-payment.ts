"use client";

import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { useCallback, useEffect, useReducer, useRef } from "react";
import {
  trackCheckoutAbandoned,
  trackCheckoutStarted,
  trackCheckoutWidgetOpened,
  trackPaymentSucceeded,
  trackPaymentUnconfirmed,
  trackPollFailure,
  trackWidgetFailure,
  WIDGET_CANCELLED_REASON,
} from "@/client/shared/analytics/track-payment";
import { getApiErrorCode, isAbortError } from "@/client/shared/api/errors";
import { getPaymentIntentErrorMessage } from "@/client/shared/api/payment-error-message";
import {
  createIdempotencyKey,
  fetchPaymentIntentStatus,
  PAYMENT_POLL_INTERVAL_MS,
  startPaymentIntent,
} from "@/client/shared/api/payment-intent";
import type { PaymentIntentStatusDto } from "@/client/shared/api/types";
import type { CheckoutSource } from "@/core/analytics/events";
import { clientLog } from "@/lib/client-logger";
import { useTranslations } from "@/lib/i18n/translate";
import { loadCloudPaymentsScript } from "@/lib/payments/cloudpayments-widget";
import { openPaymentWidget } from "@/lib/payments/open-payment-widget";
import { toast } from "../../../../components/toast";
import { followPayment, readOutcomeAfterWidget } from "../utils/follow-payment";
import {
  decideRecovery,
  decideStoredStatus,
  getPaymentFailureTextKey,
  type RecoveryTrigger,
  readPaymentStatus,
} from "../utils/payment-recovery";
import {
  buildReturnUrl,
  clearPaymentSession,
  clearStoredPaymentOf,
  getStoredPaymentIntent,
  isStoredDeclineDismissed,
  isStoredPaymentReportedPaid,
  markStoredDeclineDismissed,
  markStoredPaymentPaid,
  removeStaleLegacyPaymentSession,
  storePaymentIntent,
  storeWidgetOpened,
} from "../utils/payment-utils";
import {
  initialPaymentState,
  type PaymentState,
  type PlanType,
  paymentReducer,
} from "./payment-reducer";

/** How long a payment is followed after the widget reports it (as it always was). */
const POLL_DEADLINE_MS = 30_000;

/** Pauses of the success sequence, so the "activating" step is seen. */
const SUCCESS_STEP_DELAY_MS = 500;

type PaymentSuccessHandling =
  /** Where the page goes after a paid subscription. */
  | { successRedirectUrl: string; onSucceeded?: never }
  /** The caller stays where it is and shows the success itself. */
  | {
      /**
       * Also fires when the screen was closed while the success was being
       * finished: use it to refresh data, not to show a screen.
       */
      onSucceeded: (status: PaymentIntentStatusDto) => void;
      successRedirectUrl?: never;
    };

export type UsePaymentOptions = PaymentSuccessHandling & {
  /** The screen that takes the payment. */
  source: CheckoutSource;
  /** Offer SBP and T-Pay beside cards (`isSubscriptionAltPaymentsEnabled`). */
  hasAlternativePaymentMethods?: boolean;
  /** Off for a screen that shows every outcome itself. */
  hasToasts?: boolean;
  /** Off for a screen that shows failures itself; follows `hasToasts`. */
  hasFailureToasts?: boolean;
  /**
   * Off: a widget the user only closed goes back to idle instead of being
   * reported as a declined payment.
   */
  isCancelDeclined?: boolean;
};

export type UsePaymentReturn = {
  state: PaymentState;
  subscribe: (planCode: PlanType) => Promise<void>;
  /** Asks once about an unconfirmed payment. */
  recheck: () => Promise<void>;
  /**
   * Stops the wait for a payment the widget reported: the state becomes
   * `unconfirmed`. False when there is no such wait to stop.
   */
  stopWaiting: () => boolean;
  /** The screen is closed or starts over. */
  reset: () => void;
};

const pause = (milliseconds: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });

export function usePayment(options: UsePaymentOptions): UsePaymentReturn {
  const {
    source,
    hasToasts = true,
    hasFailureToasts = hasToasts,
    isCancelDeclined = true,
    hasAlternativePaymentMethods = false,
  } = options;
  const t = useTranslations("auth.subscription");
  const tErrors = useTranslations("errors");
  const router = useRouter();
  const {
    update: updateSession,
    status: sessionStatus,
    data: session,
  } = useSession();
  const userId = session?.user?.id;

  const [state, dispatch] = useReducer(paymentReducer, initialPaymentState);

  const optionsRef = useRef(options);
  optionsRef.current = options;

  // Guards: one follow at a time, and no recovery while one runs or is polling.
  // The follow (or the success that ends it) holds its controller here.
  const followControllerRef = useRef<AbortController | null>(null);
  const checkControllerRef = useRef<AbortController | null>(null);
  const isCompletingRef = useRef(false);
  const isCreatingRef = useRef(false);
  const isRecoveringRef = useRef(false);
  // Grows when the screen is closed or starts over: what was started before it
  // shows nothing and opens no widget.
  const generationRef = useRef(0);
  const followedIntentRef = useRef<string | null>(null);
  /** The intent the widget reported as paid. */
  const paidIntentRef = useRef<string | null>(null);
  /** The intent whose decline was last put on screen. */
  const declinedIntentRef = useRef<string | null>(null);
  const phaseRef = useRef(state.phase);
  phaseRef.current = state.phase;
  // Aborted when the page is left. React may also run the effect below again on
  // a screen that stays (a click replayed during hydration in development, Fast
  // Refresh), so this says "gone" only until the next setup, and it never
  // changes the generation.
  const unmountControllerRef = useRef<AbortController | null>(null);
  const isLeft = useCallback(
    (): boolean => unmountControllerRef.current?.signal.aborted === true,
    []
  );

  /** Stops a running follow or recheck; a success being finished runs on. */
  const stopFollowing = useCallback(() => {
    followControllerRef.current?.abort();
    followControllerRef.current = null;
    checkControllerRef.current?.abort();
    checkControllerRef.current = null;
    isCompletingRef.current = false;
  }, []);

  /** Drops whatever is under way; the stored payment stays. */
  const abandon = useCallback(() => {
    generationRef.current += 1;
    stopFollowing();
    isCreatingRef.current = false;
    paidIntentRef.current = null;
  }, [stopFollowing]);

  useEffect(() => {
    const controller = new AbortController();
    unmountControllerRef.current = controller;

    return () => {
      controller.abort();
      stopFollowing();
    };
  }, [stopFollowing]);

  const failPayment = useCallback(
    (message: string, type: "PAYMENT_FAILED" | "CREATE_FAILED") => {
      dispatch({ type, error: message });
      if (hasFailureToasts) {
        toast({ type: "error", description: message });
      }
    },
    [hasFailureToasts]
  );

  /** The normal end of a paid subscription. */
  const completePayment = useCallback(
    async (intentId: string, status: PaymentIntentStatusDto) => {
      const generation = generationRef.current;
      const isShown = (): boolean => generationRef.current === generation;

      trackPaymentSucceeded("subscription", status, source);
      dispatch({ type: "SET_STATUS", status: "activating" });
      await pause(SUCCESS_STEP_DELAY_MS);

      if (isShown()) {
        dispatch({ type: "PAYMENT_SUCCEEDED" });
        if (hasToasts) {
          toast({ type: "success", description: t("success") });
        }
      }
      clearStoredPaymentOf(intentId);

      await pause(SUCCESS_STEP_DELAY_MS);
      try {
        // The empty payload makes it a POST, which is what tells the server to
        // re-read the claims from the database; it carries no claims itself.
        await updateSession({});
      } catch (error) {
        // The subscription is paid whatever happens to the session.
        clientLog.error("[Payment] Could not refresh the session", {
          message: error instanceof Error ? error.name : "unknown",
        });
      }

      const { onSucceeded, successRedirectUrl } = optionsRef.current;
      if (onSucceeded) {
        onSucceeded(status);
        return;
      }
      // Someone who has left the page is not pulled away from where they are.
      if (!isLeft()) {
        router.replace(successRedirectUrl);
      }
    },
    [source, hasToasts, t, updateSession, router, isLeft]
  );

  /**
   * Follows one payment to its end and shows the outcome. The expiry is the
   * intent's own (`expiresAt`), so what other tabs do to localStorage cannot
   * make a paid payment look failed here.
   */
  const followIntent = useCallback(
    async (intentId: string, expiresAt: string, abortSignal?: AbortSignal) => {
      if (followControllerRef.current) {
        clientLog.info("[Payment] Polling already in progress, skipping");
        return;
      }
      const controller = new AbortController();
      const outerSignal = abortSignal ?? unmountControllerRef.current?.signal;
      const forwardAbort = (): void => controller.abort();
      if (outerSignal?.aborted) {
        controller.abort();
      }
      outerSignal?.addEventListener("abort", forwardAbort, { once: true });
      followControllerRef.current = controller;
      followedIntentRef.current = intentId;

      try {
        dispatch({ type: "SET_STATUS", status: "verifying" });
        // The last answer is kept for the success (amount, currency).
        const lastRead: { status: PaymentIntentStatusDto | null } = {
          status: null,
        };
        const followed = await followPayment({
          fetchStatus: async (id, signal) => {
            lastRead.status = await fetchPaymentIntentStatus(id, signal);
            return lastRead.status;
          },
          intentId,
          expiresAt,
          deadlineMs: POLL_DEADLINE_MS,
          pollIntervalMs: PAYMENT_POLL_INTERVAL_MS,
          signal: controller.signal,
          onStatus: (status) => {
            const known = readPaymentStatus(status);
            // `failed` is not final here: see `followPayment`. `expired` is
            // shown by the outcome, which may read it as unconfirmed.
            if (
              known &&
              known !== "failed" &&
              known !== "expired" &&
              !controller.signal.aborted
            ) {
              dispatch({ type: "SET_STATUS", status: known });
            }
          },
          onError: (error) =>
            clientLog.error("[Payment] Polling error", {
              code: getApiErrorCode(error),
            }),
        });
        // Stopped, closed or left while the answer came: drop it.
        if (controller.signal.aborted) {
          return;
        }
        const outcome = readOutcomeAfterWidget(
          followed,
          paidIntentRef.current === intentId
        );

        switch (outcome.kind) {
          case "succeeded": {
            if (lastRead.status) {
              isCompletingRef.current = true;
              await completePayment(intentId, lastRead.status);
            }
            return;
          }
          case "failed": {
            trackPollFailure(
              "subscription",
              outcome.failureCode,
              "failed",
              source
            );
            failPayment(
              t(getPaymentFailureTextKey(outcome.failureCode)),
              "PAYMENT_FAILED"
            );
            clearStoredPaymentOf(intentId);
            return;
          }
          case "expired": {
            trackPollFailure("subscription", null, "expired", source);
            dispatch({ type: "SET_STATUS", status: "expired" });
            failPayment(t("error"), "PAYMENT_FAILED");
            clearStoredPaymentOf(intentId);
            return;
          }
          case "timed_out": {
            // Nobody reported a payment and the server has seen none (a
            // declined card is no payment): there is nothing to tell.
            const lastStatus = lastRead.status?.status;
            if (
              paidIntentRef.current !== intentId &&
              (lastStatus === "pending" || lastStatus === "failed")
            ) {
              dispatch({ type: "RESET" });
              return;
            }
            // The entry stays: recovery still has to find the payment.
            trackPaymentUnconfirmed("subscription", intentId, source);
            dispatch({ type: "PAYMENT_UNCONFIRMED" });
            return;
          }
          case "aborted": {
            return;
          }
          default: {
            const unhandled: never = outcome;
            throw new Error(`Unhandled outcome: ${JSON.stringify(unhandled)}`);
          }
        }
      } finally {
        outerSignal?.removeEventListener("abort", forwardAbort);
        if (followControllerRef.current === controller) {
          followControllerRef.current = null;
          isCompletingRef.current = false;
        }
      }
    },
    [t, source, completePayment, failPayment]
  );

  // Store the latest function to avoid useEffect re-triggers
  const followIntentRef = useRef(followIntent);
  followIntentRef.current = followIntent;
  const failPaymentRef = useRef((_failureCode: string | null): void => {
    // Replaced on every render below.
  });
  failPaymentRef.current = (failureCode) =>
    failPayment(t(getPaymentFailureTextKey(failureCode)), "PAYMENT_FAILED");

  // Follow a payment started earlier: when the page opens (reload, redirect
  // back from a bank) and whenever the tab becomes visible again.
  useEffect(() => {
    if (sessionStatus === "loading" || !userId) {
      return;
    }
    const abortController = new AbortController();
    const { signal } = abortController;

    const isBusy = (): boolean =>
      isCreatingRef.current ||
      followControllerRef.current !== null ||
      checkControllerRef.current !== null;

    const recover = async (trigger: RecoveryTrigger) => {
      if (isRecoveringRef.current || isBusy()) {
        return;
      }
      isRecoveringRef.current = true;

      try {
        // A legacy entry is never followed, and is removed once it is stale.
        removeStaleLegacyPaymentSession();
        const decision = decideRecovery({
          search: window.location.search,
          stored: getStoredPaymentIntent(),
        });
        if (decision.action === "discard") {
          clearPaymentSession();
          return;
        }
        if (decision.action === "ignore") {
          return;
        }
        const { intentId, expiresAt } = decision.intent;
        const generation = generationRef.current;
        // A checkout, a recheck or a follow began, or the screen was closed,
        // while the payment was being read: the answer is nobody's any more.
        const isOvertaken = (): boolean =>
          isBusy() || generationRef.current !== generation;

        try {
          const data = await fetchPaymentIntentStatus(intentId, signal);
          if (isOvertaken()) {
            return;
          }
          // Unless it is followed, the entry stays: it dies by its own expiry,
          // and a payment finished in a bank app is picked up later.
          const action = decideStoredStatus(data.status, trigger, {
            isReportedPaid: isStoredPaymentReportedPaid(intentId),
            isShowingDeclined: phaseRef.current === "declined",
            isDeclineDismissed: isStoredDeclineDismissed(intentId),
          });
          if (action === "report_declined") {
            declinedIntentRef.current = intentId;
            failPaymentRef.current(data.failureCode);
          }
          if (action !== "follow") {
            return;
          }
        } catch (error) {
          if (isAbortError(error) || isOvertaken()) {
            return;
          }
          if (getApiErrorCode(error) === "NOT_FOUND") {
            clearStoredPaymentOf(intentId);
            return;
          }
          // Any other failure: follow the payment anyway, it may recover.
          clientLog.info("[Payment] Could not read the stored payment once", {
            code: getApiErrorCode(error),
          });
        }

        // Reported as paid before the reload: it cannot end as declined.
        if (isStoredPaymentReportedPaid(intentId)) {
          paidIntentRef.current = intentId;
        }
        dispatch({ type: "FOLLOW_STARTED" });
        await followIntentRef.current(intentId, expiresAt, signal);
      } finally {
        isRecoveringRef.current = false;
      }
    };

    const recoverAndLog = (trigger: RecoveryTrigger) => {
      recover(trigger).catch((error: unknown) => {
        clientLog.error("[Payment] Recovery failed", {
          message: error instanceof Error ? error.message : "unknown",
        });
      });
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        recoverAndLog("visibility");
      }
    };

    recoverAndLog("mount");
    document.addEventListener("visibilitychange", handleVisibilityChange);

    // Cleanup: abort ongoing polling on unmount
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      abortController.abort();
    };
  }, [sessionStatus, userId]);

  const subscribe = useCallback(
    async (planCode: PlanType) => {
      // One click, one intent: a second call while it is being made is dropped.
      if (isCreatingRef.current) {
        return;
      }
      // A new checkout: nothing of an earlier payment may reach its screen.
      abandon();
      isCreatingRef.current = true;
      const generation = generationRef.current;
      const isReplaced = (): boolean => generationRef.current !== generation;
      // Read only after an `await` or in a widget callback, when a remounted
      // screen has set itself up again.
      const isAbandoned = (): boolean => isReplaced() || isLeft();

      trackCheckoutStarted("subscription", source, { planCode });
      try {
        dispatch({ type: "START_PAYMENT" });

        // The script first: a page that cannot load it makes no intent.
        await loadCloudPaymentsScript();

        // One key per click; a retry of a lost answer reuses it (inside).
        const intent = await startPaymentIntent(
          { kind: "subscription", planCode },
          createIdempotencyKey()
        );

        // Closed while the intent was being made: nothing is opened.
        if (isAbandoned()) {
          return;
        }

        // Kept for redirect recovery, keyed by the intent id.
        storePaymentIntent(intent.id, intent.expiresAt);

        // Set by `onSuccess` and `onFail`: a close after either is not an
        // abandonment, and `onComplete` also runs after both.
        let hasWidgetReportedOutcome = false;

        /**
         * The widget was closed with no payment reported: a recovery follow of
         * this intent would put the wait back, so it stops too.
         */
        const closeWidget = (): void => {
          const isPaid = paidIntentRef.current === intent.id;
          if (isAbandoned() || isPaid || isCompletingRef.current) {
            return;
          }
          if (followedIntentRef.current === intent.id) {
            stopFollowing();
          }
          dispatch({ type: "WIDGET_CLOSED" });
        };

        openPaymentWidget({
          cloudpayments: intent.cloudpayments,
          returnUrl: buildReturnUrl(intent.id),
          hasSubscriptionAlternativeMethods: hasAlternativePaymentMethods,
          callbacks: {
            onSuccess: async () => {
              hasWidgetReportedOutcome = true;
              // Kept across a reload, also when this screen is already gone.
              markStoredPaymentPaid(intent.id);
              // Paid after the screen was closed: recovery finds it.
              if (isAbandoned()) {
                return;
              }
              paidIntentRef.current = intent.id;
              // A follow of an earlier payment must not swallow this one.
              if (followedIntentRef.current !== intent.id) {
                stopFollowing();
              }
              // Again: after a declined card the progress screen was closed.
              dispatch({ type: "WIDGET_SUCCEEDED" });
              await followIntent(intent.id, intent.expiresAt);
            },
            onFail: (reason) => {
              hasWidgetReportedOutcome = true;
              // `reason` is free text: it is logged, never tracked.
              trackWidgetFailure("subscription", reason, source);
              // A payment reported as paid is never taken back.
              if (paidIntentRef.current === intent.id) {
                return;
              }
              if (reason === WIDGET_CANCELLED_REASON && !isCancelDeclined) {
                // Only closed. A later `onSuccess` is still followed.
                closeWidget();
                return;
              }
              // The entry stays: the widget offers another attempt, which may
              // leave for a bank app.
              clientLog.error("[CloudPayments] Payment failed", { reason });
              if (!isAbandoned()) {
                declinedIntentRef.current = intent.id;
                failPayment(t("error"), "PAYMENT_FAILED");
              }
            },
            onComplete: (paymentResult) => {
              // Widget closed - reset UI state but DON'T clear localStorage
              // For redirect-based payments (T-Pay, SberPay), the widget closes before
              // payment completes. localStorage is needed for recovery when user returns.
              if (!paymentResult?.success) {
                if (!hasWidgetReportedOutcome) {
                  trackCheckoutAbandoned("subscription", source);
                }
                // A wait for a reported payment stays on screen.
                closeWidget();
              }
            },
          },
        });

        trackCheckoutWidgetOpened("subscription", source);

        // Mark that widget.pay() was called - this is the checkpoint for session recovery.
        // A reload before it leaves an entry recovery ignores.
        storeWidgetOpened();
        dispatch({ type: "WIDGET_OPENED" });
      } catch (error) {
        clientLog.error("[Payment] Could not start a subscription payment", {
          code: getApiErrorCode(error),
        });
        if (isAbandoned()) {
          return;
        }
        const message = getPaymentIntentErrorMessage(error);
        if (message === null) {
          dispatch({ type: "WIDGET_CLOSED" });
          return;
        }
        failPayment(tErrors(message.key, message.values), "CREATE_FAILED");
      } finally {
        if (!isReplaced()) {
          isCreatingRef.current = false;
        }
      }
    },
    [
      source,
      isCancelDeclined,
      hasAlternativePaymentMethods,
      t,
      tErrors,
      followIntent,
      failPayment,
      abandon,
      stopFollowing,
      isLeft,
    ]
  );

  const recheck = useCallback(async () => {
    const intentId = followedIntentRef.current;
    const isBusy =
      followControllerRef.current !== null ||
      checkControllerRef.current !== null;
    if (state.phase !== "unconfirmed" || !intentId || isBusy) {
      return;
    }
    const controller = new AbortController();
    checkControllerRef.current = controller;
    dispatch({ type: "CHECK_STARTED" });

    try {
      const status = await fetchPaymentIntentStatus(
        intentId,
        controller.signal
      );
      if (controller.signal.aborted) {
        return;
      }
      if (status.status === "succeeded") {
        followControllerRef.current = controller;
        isCompletingRef.current = true;
        dispatch({ type: "FOLLOW_STARTED" });
        await completePayment(intentId, status);
        return;
      }
    } catch (error) {
      if (controller.signal.aborted) {
        return;
      }
      clientLog.info("[Payment] Could not check the payment", {
        code: getApiErrorCode(error),
      });
    } finally {
      if (checkControllerRef.current === controller) {
        checkControllerRef.current = null;
      }
      if (followControllerRef.current === controller) {
        followControllerRef.current = null;
        isCompletingRef.current = false;
      }
    }
    dispatch({ type: "CHECK_FINISHED" });
  }, [state.phase, completePayment]);

  const stopWaiting = useCallback((): boolean => {
    const controller = followControllerRef.current;
    const isPaidInWidget =
      paidIntentRef.current !== null &&
      paidIntentRef.current === followedIntentRef.current;
    if (!(controller && isPaidInWidget) || isCompletingRef.current) {
      return false;
    }
    controller.abort();
    followControllerRef.current = null;
    dispatch({ type: "PAYMENT_UNCONFIRMED" });

    return true;
  }, []);

  // The stored payment stays: it may still be paid, or be another tab's.
  const reset = useCallback(() => {
    // A closed decline is not brought up again after a reload.
    if (phaseRef.current === "declined" && declinedIntentRef.current) {
      markStoredDeclineDismissed(declinedIntentRef.current);
    }
    abandon();
    dispatch({ type: "RESET" });
  }, [abandon]);

  return {
    state,
    subscribe,
    recheck,
    stopWaiting,
    reset,
  };
}

// Re-export types for convenience
export type { PlanType } from "./payment-reducer";
