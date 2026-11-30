"use client";

import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { useCallback, useEffect, useReducer, useRef } from "react";
import { getApiErrorCode, isAbortError } from "@/client/shared/api/errors";
import { getPaymentIntentErrorMessage } from "@/client/shared/api/payment-error-message";
import {
  createIdempotencyKey,
  fetchPaymentIntentStatus,
  getRateLimitWaitMs,
  PAYMENT_POLL_INTERVAL_MS,
  startPaymentIntent,
} from "@/client/shared/api/payment-intent";
import { clientLog } from "@/lib/client-logger";
import { useTranslations } from "@/lib/i18n/translate";
import { loadCloudPaymentsScript } from "@/lib/payments/cloudpayments-widget";
import { openPaymentWidget } from "@/lib/payments/open-payment-widget";
import { toast } from "../../../../components/toast";
import {
  decideRecovery,
  getPaymentFailureTextKey,
  readPaymentStatus,
} from "../utils/payment-recovery";
import {
  buildReturnUrl,
  clearLegacyPaymentSession,
  clearPaymentSession,
  getStoredPaymentIntent,
  isPaymentSessionExpired,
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

  // Polling guard to prevent concurrent polling loops
  const isPollingRef = useRef(false);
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

  const pollPaymentStatus = useCallback(
    async (intentId: string, abortSignal?: AbortSignal) => {
      if (isPollingRef.current) {
        clientLog.info("[Payment] Polling already in progress, skipping");
        return;
      }
      isPollingRef.current = true;
      const signal = abortSignal ?? unmountControllerRef.current?.signal;

      try {
        dispatch({ type: "SET_STATUS", status: "verifying" });
        const deadline = Date.now() + POLL_DEADLINE_MS;

        while (Date.now() < deadline) {
          if (signal?.aborted) {
            return;
          }

          const stored = getStoredPaymentIntent();
          if (!stored || isPaymentSessionExpired(stored.expiresAt)) {
            dispatch({ type: "SET_STATUS", status: "expired" });
            dispatch({ type: "PAYMENT_FAILED", error: t("error") });
            clearPaymentSession();
            return;
          }

          let waitMs = PAYMENT_POLL_INTERVAL_MS;
          try {
            const data = await fetchPaymentIntentStatus(intentId, signal);
            const status = readPaymentStatus(data.status);
            if (status) {
              dispatch({ type: "SET_STATUS", status });
            }

            if (data.status === "succeeded") {
              dispatch({ type: "SET_STATUS", status: "activating" });
              await pause(SUCCESS_STEP_DELAY_MS);

              dispatch({ type: "PAYMENT_SUCCEEDED" });
              toast({ type: "success", description: t("success") });
              clearPaymentSession();

              await pause(SUCCESS_STEP_DELAY_MS);
              await handleSessionUpdate();
              return;
            }

            if (data.status === "failed" || data.status === "expired") {
              failPayment(t(getPaymentFailureTextKey(data.failureCode)));
              clearPaymentSession();
              return;
            }
          } catch (error) {
            if (isAbortError(error)) {
              return;
            }
            const rateLimitWaitMs = getRateLimitWaitMs(error);
            if (rateLimitWaitMs === null) {
              clientLog.error("[Payment] Polling error", {
                code: getApiErrorCode(error),
              });
            } else {
              waitMs = rateLimitWaitMs;
            }
          }

          await pause(waitMs);
        }

        // Timeout: show error with retry option
        dispatch({ type: "PAYMENT_FAILED", error: t("error") });
      } finally {
        isPollingRef.current = false;
      }
    },
    [t, handleSessionUpdate, failPayment]
  );

  // Store latest pollPaymentStatus ref to avoid useEffect re-triggers
  const pollPaymentStatusRef = useRef(pollPaymentStatus);
  pollPaymentStatusRef.current = pollPaymentStatus;

  // Follow a payment started earlier (reload, or a redirect back from a bank)
  useEffect(() => {
    if (sessionStatus === "loading" || !userId) {
      return;
    }
    const abortController = new AbortController();

    const recover = async () => {
      // Whatever an old tab left (the legacy session id) can no longer be followed.
      clearLegacyPaymentSession();
      const decision = decideRecovery({
        search: window.location.search,
        stored: getStoredPaymentIntent(),
      });
      if (decision.action === "ignore") {
        clearPaymentSession();
        return;
      }
      const { intentId } = decision.intent;

      // A payment that is still pending after the widget was opened and the
      // page reloaded was never paid: do not show a verifying dialog for it.
      try {
        const data = await fetchPaymentIntentStatus(
          intentId,
          abortController.signal
        );
        if (data.status === "pending") {
          clearPaymentSession();
          return;
        }
      } catch (error) {
        if (isAbortError(error)) {
          return;
        }
        if (getApiErrorCode(error) === "NOT_FOUND") {
          clearPaymentSession();
          return;
        }
        // Any other failure: follow the payment anyway, it may recover.
        clientLog.info("[Payment] Could not read the stored payment once", {
          code: getApiErrorCode(error),
        });
      }

      dispatch({ type: "START_PAYMENT" });
      await pollPaymentStatusRef.current(intentId, abortController.signal);
    };

    recover().catch((error: unknown) => {
      clientLog.error("[Payment] Recovery failed", {
        message: error instanceof Error ? error.message : "unknown",
      });
    });

    // Cleanup: abort ongoing polling on unmount
    return () => {
      abortController.abort();
    };
  }, [sessionStatus, userId]);

  const subscribe = useCallback(
    async (planCode: PlanType) => {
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

        openPaymentWidget({
          cloudpayments: intent.cloudpayments,
          returnUrl: buildReturnUrl(intent.id),
          callbacks: {
            onSuccess: async () => {
              await pollPaymentStatus(intent.id);
            },
            onFail: (reason) => {
              clearPaymentSession();
              clientLog.error("[CloudPayments] Payment failed", { reason });
              failPayment(t("error"));
            },
            onComplete: (paymentResult) => {
              // Widget closed - reset UI state but DON'T clear localStorage
              // For redirect-based payments (T-Pay, SberPay), the widget closes before
              // payment completes. localStorage is needed for recovery when user returns.
              if (!paymentResult?.success) {
                dispatch({ type: "WIDGET_CLOSED" });
              }
            },
          },
        });

        // Mark that widget.pay() was called - this is the checkpoint for session recovery.
        // If user refreshes before this point, the session will be cleared as stale.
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
    [t, tErrors, pollPaymentStatus, failPayment]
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
