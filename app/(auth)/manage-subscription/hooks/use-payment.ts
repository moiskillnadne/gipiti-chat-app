"use client";

import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { useCallback, useEffect, useReducer, useRef } from "react";
import { track } from "@/client/shared/analytics/analytics";
import {
  trackPaymentSucceeded,
  trackPaymentUnconfirmed,
  trackPollFailure,
  trackWidgetFailure,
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
import { clientLog } from "@/lib/client-logger";
import { useTranslations } from "@/lib/i18n/translate";
import { loadCloudPaymentsScript } from "@/lib/payments/cloudpayments-widget";
import { openPaymentWidget } from "@/lib/payments/open-payment-widget";
import { toast } from "../../../../components/toast";
import { followPayment } from "../utils/follow-payment";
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

export type UsePaymentOptions = {
  successRedirectUrl?: string;
};

export type UsePaymentReturn = {
  state: PaymentState;
  subscribe: (planCode: PlanType) => Promise<void>;
  reset: () => void;
};

const pause = (milliseconds: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });

export function usePayment(options: UsePaymentOptions = {}): UsePaymentReturn {
  const { successRedirectUrl = "/chat" } = options;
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

  // Guards: one poll at a time, and no recovery while one runs or is polling.
  const isPollingRef = useRef(false);
  const isRecoveringRef = useRef(false);
  // Aborts the polling when the page is left
  const unmountControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    unmountControllerRef.current = controller;

    return () => controller.abort();
  }, []);

  const handleSessionUpdate = useCallback(async () => {
    // The empty payload makes it a POST, which is what tells the server to
    // re-read the claims from the database; it carries no claims itself.
    await updateSession({});
    router.replace(successRedirectUrl);
  }, [updateSession, router, successRedirectUrl]);

  const failPayment = useCallback((message: string) => {
    dispatch({ type: "PAYMENT_FAILED", error: message });
    toast({ type: "error", description: message });
  }, []);

  /**
   * Follows one payment to its end and shows the outcome. The expiry is the
   * intent's own (`expiresAt`), so what other tabs do to localStorage cannot
   * make a paid payment look failed here.
   */
  const followIntent = useCallback(
    async (intentId: string, expiresAt: string, abortSignal?: AbortSignal) => {
      if (isPollingRef.current) {
        clientLog.info("[Payment] Polling already in progress, skipping");
        return;
      }
      isPollingRef.current = true;

      try {
        dispatch({ type: "SET_STATUS", status: "verifying" });
        // The last answer is kept for the analytics event (amount, currency).
        const lastRead: { status: PaymentIntentStatusDto | null } = {
          status: null,
        };
        const outcome = await followPayment({
          fetchStatus: async (id, signal) => {
            lastRead.status = await fetchPaymentIntentStatus(id, signal);
            return lastRead.status;
          },
          intentId,
          expiresAt,
          deadlineMs: POLL_DEADLINE_MS,
          pollIntervalMs: PAYMENT_POLL_INTERVAL_MS,
          signal: abortSignal ?? unmountControllerRef.current?.signal,
          onStatus: (status) => {
            const known = readPaymentStatus(status);
            // `failed` is not final here: see `followPayment`.
            if (known && known !== "failed") {
              dispatch({ type: "SET_STATUS", status: known });
            }
          },
          onError: (error) =>
            clientLog.error("[Payment] Polling error", {
              code: getApiErrorCode(error),
            }),
        });

        switch (outcome.kind) {
          case "succeeded": {
            if (lastRead.status) {
              trackPaymentSucceeded("subscription", lastRead.status);
            }
            dispatch({ type: "SET_STATUS", status: "activating" });
            await pause(SUCCESS_STEP_DELAY_MS);

            dispatch({ type: "PAYMENT_SUCCEEDED" });
            toast({ type: "success", description: t("success") });
            clearStoredPaymentOf(intentId);

            await pause(SUCCESS_STEP_DELAY_MS);
            await handleSessionUpdate();
            return;
          }
          case "failed": {
            trackPollFailure("subscription", outcome.failureCode, "failed");
            failPayment(t(getPaymentFailureTextKey(outcome.failureCode)));
            clearStoredPaymentOf(intentId);
            return;
          }
          case "expired": {
            trackPollFailure("subscription", null, "expired");
            dispatch({ type: "SET_STATUS", status: "expired" });
            failPayment(t("error"));
            clearStoredPaymentOf(intentId);
            return;
          }
          case "timed_out": {
            trackPaymentUnconfirmed("subscription", intentId);
            // Show the error with a retry option
            dispatch({ type: "PAYMENT_FAILED", error: t("error") });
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
        isPollingRef.current = false;
      }
    },
    [t, handleSessionUpdate, failPayment]
  );

  // Store the latest function to avoid useEffect re-triggers
  const followIntentRef = useRef(followIntent);
  followIntentRef.current = followIntent;
  const failPaymentRef = useRef((_failureCode: string | null): void => {
    // Replaced on every render below.
  });
  failPaymentRef.current = (failureCode) =>
    failPayment(t(getPaymentFailureTextKey(failureCode)));

  // Follow a payment started earlier: when the page opens (reload, redirect
  // back from a bank) and whenever the tab becomes visible again.
  useEffect(() => {
    if (sessionStatus === "loading" || !userId) {
      return;
    }
    const abortController = new AbortController();
    const { signal } = abortController;

    const recover = async (trigger: RecoveryTrigger) => {
      if (isRecoveringRef.current || isPollingRef.current) {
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

        try {
          const data = await fetchPaymentIntentStatus(intentId, signal);
          // Unless it is followed, the entry stays: it dies by its own expiry,
          // and a payment finished in a bank app is picked up later.
          const action = decideStoredStatus(data.status, trigger);
          if (action === "report_declined") {
            failPaymentRef.current(data.failureCode);
          }
          if (action !== "follow") {
            return;
          }
        } catch (error) {
          if (isAbortError(error)) {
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

        dispatch({ type: "START_PAYMENT" });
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
      track("checkout_started", { kind: "subscription", planCode });
      try {
        dispatch({ type: "START_PAYMENT" });

        // The script first: a page that cannot load it makes no intent.
        await loadCloudPaymentsScript();

        // One key per click; a retry of a lost answer reuses it (inside).
        const intent = await startPaymentIntent(
          { kind: "subscription", planCode },
          createIdempotencyKey()
        );

        // Kept for redirect recovery, keyed by the intent id.
        storePaymentIntent(intent.id, intent.expiresAt);

        // Set by `onSuccess` and `onFail`: a close after either is not an
        // abandonment, and `onComplete` also runs after both.
        let hasWidgetReportedOutcome = false;

        openPaymentWidget({
          cloudpayments: intent.cloudpayments,
          returnUrl: buildReturnUrl(intent.id),
          callbacks: {
            onSuccess: async () => {
              hasWidgetReportedOutcome = true;
              // Again: after a declined card the progress screen was closed.
              dispatch({ type: "START_PAYMENT" });
              await followIntent(intent.id, intent.expiresAt);
            },
            onFail: (reason) => {
              hasWidgetReportedOutcome = true;
              // `reason` is free text: it is logged, never tracked.
              trackWidgetFailure("subscription", reason);
              // The entry stays: the widget offers another attempt, which may
              // leave for a bank app.
              clientLog.error("[CloudPayments] Payment failed", { reason });
              failPayment(t("error"));
            },
            onComplete: (paymentResult) => {
              // Widget closed - reset UI state but DON'T clear localStorage
              // For redirect-based payments (T-Pay, SberPay), the widget closes before
              // payment completes. localStorage is needed for recovery when user returns.
              if (!paymentResult?.success) {
                if (!hasWidgetReportedOutcome) {
                  track("checkout_abandoned", { kind: "subscription" });
                }
                dispatch({ type: "WIDGET_CLOSED" });
              }
            },
          },
        });

        track("checkout_widget_opened", { kind: "subscription" });

        // Mark that widget.pay() was called - this is the checkpoint for session recovery.
        // A reload before it leaves an entry recovery ignores.
        storeWidgetOpened();
      } catch (error) {
        clientLog.error("[Payment] Could not start a subscription payment", {
          code: getApiErrorCode(error),
        });
        const message = getPaymentIntentErrorMessage(error);
        if (message === null) {
          dispatch({ type: "WIDGET_CLOSED" });
          return;
        }
        failPayment(tErrors(message.key, message.values));
      }
    },
    [t, tErrors, followIntent, failPayment]
  );

  const reset = useCallback(() => {
    dispatch({ type: "RESET" });
    clearPaymentSession();
  }, []);

  return {
    state,
    subscribe,
    reset,
  };
}

// Re-export types for convenience
export type { PlanType } from "./payment-reducer";
