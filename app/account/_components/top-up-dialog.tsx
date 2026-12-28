"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { track } from "@/client/shared/analytics/analytics";
import {
  trackPaymentSucceeded,
  trackWidgetFailure,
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
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useIsMobile } from "@/hooks/use-mobile";
import { majorToMinorUnits } from "@/lib/billing/money";
import { clientLog } from "@/lib/client-logger";
import { useTranslations } from "@/lib/i18n/translate";
import { loadCloudPaymentsScript } from "@/lib/payments/cloudpayments-widget";
import { openPaymentWidget } from "@/lib/payments/open-payment-widget";
import { createFlowGuard } from "./flow-guard";
import type { RecoveredTopup } from "./run-topup-recovery-check";
import styles from "./top-up.module.css";
import {
  checkStatusOnce,
  endOfPolling,
  type PollResult,
  readStatusResponse,
  stageFromPollResult,
  type TopupStage,
  unconfirmedStage,
} from "./top-up-poll-outcome";
import { clearStoredTopupOf, storeTopup } from "./top-up-recovery";
import {
  TopupAmountStage,
  TopupDeclined,
  TopupProcessing,
  TopupSuccess,
} from "./top-up-stages";
import { TopupUnconfirmed } from "./top-up-unconfirmed";
import { useTopupAmount } from "./use-topup-amount";
import { useTopupBonus } from "./use-topup-bonus";

const DEFAULT_AMOUNT_MAJOR = 1000;
const MAX_POLL_ATTEMPTS = 60;

type TopUpDialogProps = {
  isOpen: boolean;
  /** Lower bound in MAJOR units; lowered for testers (matches the server). */
  minAmountMajor: number;
  /** The exponent of the balance's currency (2 for RUB), to send the amount in minor units. */
  minorUnits: number;
  onOpenChange: (open: boolean) => void;
  /** The top-up widget also offers SBP, T-Pay and SberPay. */
  hasAlternativePaymentMethods: boolean;
  /** The next payment still earns the invited friend's bonus. */
  hasFirstPaymentBonus: boolean;
  /** A payment found after a bank app: the dialog opens on its success screen. */
  recoveredTopup?: RecoveredTopup | null;
};

function delay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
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
}

export function TopUpDialog({
  isOpen,
  minAmountMajor,
  minorUnits,
  onOpenChange,
  hasAlternativePaymentMethods,
  hasFirstPaymentBonus,
  recoveredTopup = null,
}: TopUpDialogProps) {
  const router = useRouter();
  const isMobile = useIsMobile();
  const t = useTranslations("auth.subscription.balance.topup");
  const tErrors = useTranslations("errors");

  const amount = useTopupAmount(DEFAULT_AMOUNT_MAJOR, minAmountMajor);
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
  // Intent id of the payment flow this dialog currently shows. Widget and
  // polling callbacks of an abandoned flow (dialog closed, «Не ждать» before
  // the widget answered, «Попробовать снова») compare against it and stop.
  const flowIntentIdRef = useRef<string | null>(null);

  // Tells a submit still waiting for the create call from one the user
  // abandoned (closed the dialog, reset): the latter must not open the widget.
  const flowGuardRef = useRef(createFlowGuard());

  const stopPolling = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
  }, []);

  useEffect(() => stopPolling, [stopPolling]);

  // A payment finished in a widget the dialog no longer follows is credited
  // by the webhook alone: re-read the page so the balance behind the dialog
  // is current whenever it is opened again.
  useEffect(() => {
    if (isOpen) {
      router.refresh();
    }
  }, [isOpen, router]);

  const resetFlow = useCallback(() => {
    flowGuardRef.current.cancel();
    stopPolling();
    flowIntentIdRef.current = null;
    resolvedRef.current = false;
    setSubmitError(null);
    setStage({ name: "amount", isSubmitting: false });
    amount.set(DEFAULT_AMOUNT_MAJOR);
    bonus.forget();
  }, [stopPolling, amount, bonus]);

  const handleOpenChange = useCallback(
    (open: boolean) => {
      if (!open) {
        resetFlow();
      }
      onOpenChange(open);
    },
    [onOpenChange, resetFlow]
  );

  const closeDialog = useCallback(
    () => handleOpenChange(false),
    [handleOpenChange]
  );

  const applyPollResult = useCallback(
    (result: PollResult, intentId: string, amountMajor: number) => {
      if (flowIntentIdRef.current !== intentId) {
        return;
      }
      if (result.kind === "succeeded") {
        // Re-render the server page so the hero pools update behind us.
        router.refresh();
      }
      const nextStage = stageFromPollResult(result, { intentId, amountMajor });
      if (nextStage) {
        if (nextStage.name === "success") {
          clearStoredTopupOf(intentId);
        }
        setStage(nextStage);
      }
    },
    [router]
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
            trackPaymentSucceeded("topup", data);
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
    [applyPollResult, stopPolling]
  );

  const handleSubmit = useCallback(async () => {
    if (!amount.isValid) {
      return;
    }

    track("checkout_started", {
      kind: "topup",
      amountMinor: majorToMinorUnits(amount.value, minorUnits),
    });
    setSubmitError(null);
    bonus.promise(amount.value);
    setStage({ name: "amount", isSubmitting: true });
    const flowToken = flowGuardRef.current.begin();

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

      // Closed or reset while the intent was being made: nothing is opened.
      // The intent expires by itself.
      if (!flowGuardRef.current.isCurrent(flowToken)) {
        return;
      }

      resolvedRef.current = false;
      flowIntentIdRef.current = intent.id;
      const isCurrentFlow = (): boolean =>
        flowIntentIdRef.current === intent.id;

      openPaymentWidget({
        cloudpayments: intent.cloudpayments,
        hasAlternativeMethods: hasAlternativePaymentMethods,
        callbacks: {
          onSuccess: () => {
            if (!isCurrentFlow()) {
              // Paid in a widget the dialog stopped following: the webhook
              // credits it; refresh so the page shows the new balance.
              router.refresh();
              return;
            }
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
            if (!isCurrentFlow()) {
              return;
            }
            trackWidgetFailure("topup", reason);
            resolvedRef.current = true;
            // The entry stays: the user may pick another method in the same
            // widget and leave for a bank app.
            setStage({ name: "declined", amountMajor });
          },
          onComplete: (paymentResult) => {
            // The user closed the widget without paying — return to the
            // amount stage. The pending intent expires server-side.
            if (
              isCurrentFlow() &&
              !(paymentResult?.success || resolvedRef.current)
            ) {
              track("checkout_abandoned", { kind: "topup" });
              setStage({ name: "amount", isSubmitting: false });
            }
          },
        },
      });

      track("checkout_widget_opened", { kind: "topup" });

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
      if (!flowGuardRef.current.isCurrent(flowToken)) {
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
    }
  }, [
    amount,
    bonus,
    minorUnits,
    hasAlternativePaymentMethods,
    t,
    tErrors,
    pollStatus,
    router,
  ]);

  const handleRetry = useCallback(() => {
    flowGuardRef.current.cancel();
    stopPolling();
    flowIntentIdRef.current = null;
    resolvedRef.current = false;
    setStage({ name: "amount", isSubmitting: false });
  }, [stopPolling]);

  /**
   * «Не ждать» on the waiting screen. Once the widget has reported a payment,
   * stopping the wait must not look like a cancellation: show the
   * "not confirmed yet" guidance instead of closing.
   */
  const handleStopWaiting = useCallback(() => {
    if (!(stage.name === "processing" && resolvedRef.current)) {
      closeDialog();
      return;
    }
    stopPolling();
    setStage(unconfirmedStage(stage, "stoppedWaiting"));
  }, [stage, closeDialog, stopPolling]);

  const handleRecheck = useCallback(async () => {
    if (stage.name !== "unconfirmed") {
      return;
    }
    stopPolling();
    const controller = new AbortController();
    abortRef.current = controller;
    setStage({ ...stage, isChecking: true });
    // The balance on the page behind the dialog may have changed meanwhile.
    router.refresh();
    const result = await checkStatusOnce(stage.intentId, controller.signal);
    // Closed while checking: the dialog has already been reset.
    if (controller.signal.aborted) {
      return;
    }
    if (result.kind === "unconfirmed") {
      setStage(unconfirmedStage(stage, result.cause, true));
      return;
    }
    applyPollResult(result, stage.intentId, stage.amountMajor);
  }, [stage, router, applyPollResult, stopPolling]);

  const stageTitleKeys: Record<TopupStage["name"], string> = {
    amount: "title",
    processing: "processing.title",
    success: "success.title",
    declined: "declined.title",
    unconfirmed: "unconfirmed.title",
  };
  const stageTitle = t(stageTitleKeys[stage.name]);

  const contentClass = isMobile
    ? "top-auto bottom-0 left-0 w-full max-w-none translate-x-0 translate-y-0 rounded-t-[20px] rounded-b-none data-[state=open]:slide-in-from-bottom-full data-[state=closed]:slide-out-to-bottom-full"
    : "w-[432px] max-w-[calc(100vw-2rem)]";

  return (
    <Dialog onOpenChange={handleOpenChange} open={isOpen}>
      <DialogContent aria-describedby={undefined} className={contentClass}>
        <DialogTitle className="sr-only">{stageTitle}</DialogTitle>
        <div className={`${styles.body} ${isMobile ? styles.bodySheet : ""}`}>
          {stage.name === "amount" && (
            <TopupAmountStage
              amount={amount}
              bonusMinor={amount.isValid ? bonus.quoteMinor(amount.value) : 0}
              isSubmitting={stage.isSubmitting}
              minAmountMajor={minAmountMajor}
              onClose={closeDialog}
              onSubmit={handleSubmit}
              submitError={submitError}
            />
          )}

          {stage.name === "processing" && (
            <TopupProcessing
              amountMajor={stage.amountMajor}
              onStopWaiting={handleStopWaiting}
            />
          )}

          {stage.name === "success" && (
            <TopupSuccess
              amountMajor={stage.amountMajor}
              balanceTotalMinor={stage.balanceTotalMinor}
              bonusMinor={bonus.promisedMinor}
              onDone={closeDialog}
            />
          )}

          {stage.name === "declined" && (
            <TopupDeclined
              amountMajor={stage.amountMajor}
              onClose={closeDialog}
              onRetry={handleRetry}
            />
          )}

          {stage.name === "unconfirmed" && (
            <TopupUnconfirmed
              amountMajor={stage.amountMajor}
              cause={stage.cause}
              hasRechecked={stage.hasRechecked}
              isChecking={stage.isChecking}
              onClose={closeDialog}
              onRecheck={handleRecheck}
            />
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
