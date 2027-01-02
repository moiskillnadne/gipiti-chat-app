"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import { PAYMENT_POLL_INTERVAL_MS } from "@/client/shared/api/payment-intent";
import type { CheckoutSource } from "@/core/analytics/events";
import { clientLog } from "@/lib/client-logger";
import { checkStatusWithDeadline } from "./check-status-with-deadline";
import {
  type RecoveredTopup,
  runTopupRecoveryCheck,
  type UnconfirmedTopup,
} from "./run-topup-recovery-check";

/** On mount the payment is asked about this many times, about 10 s in total. */
export const MOUNT_CHECK_ATTEMPTS = 5;

/** How often a payment under a reminder is asked about, on a visible tab. */
export const REMINDER_CHECK_INTERVAL_MS = 10_000;

const waitForPoll = (signal: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    const timer = setTimeout(resolve, PAYMENT_POLL_INTERVAL_MS);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true }
    );
  });

const logRecoveryFailure = (error: unknown): void => {
  clientLog.error("[TopUp] Recovery check failed", {
    message: error instanceof Error ? error.name : "unknown",
  });
};

type RecoveryOptions = {
  /** The screen a recovered payment is reported under. */
  source: CheckoutSource;
  /** The dialog follows its own payment while open: no recovery then. */
  isDialogOpen: boolean;
  onRecovered: (recovered: RecoveredTopup) => void;
  /** A payment still not credited; see `runTopupRecoveryCheck`. */
  onUnconfirmed?: (unconfirmed: UnconfirmedTopup) => void;
  /** A reminder shown is stale; see `runTopupRecoveryCheck`. */
  onNothingToRemind?: () => void;
  /** A reminder is on screen: keep asking, so that it does not go stale. */
  isReminding?: boolean;
};

/**
 * Finds a top-up the dialog no longer follows (the page was reloaded or a bank
 * app opened a new tab) and reports it once it is credited, or as unconfirmed
 * to `onUnconfirmed`. Checked every 10 s while `isReminding`, on mount,
 * each time the tab becomes visible and when the dialog closes. The dialog
 * refreshes the page itself when the reported payment opens it.
 */
export const useTopupRecovery = ({
  source,
  isDialogOpen,
  onRecovered,
  onUnconfirmed,
  onNothingToRemind,
  isReminding = false,
}: RecoveryOptions): void => {
  const isDialogOpenRef = useRef(isDialogOpen);
  const onRecoveredRef = useRef(onRecovered);
  const onUnconfirmedRef = useRef(onUnconfirmed);
  const onNothingToRemindRef = useRef(onNothingToRemind);
  const runCheckRef = useRef<((attempts: number) => void) | null>(null);
  const wasDialogOpenRef = useRef(isDialogOpen);

  // Before an awaited check resumes the refs must be current.
  useLayoutEffect(() => {
    isDialogOpenRef.current = isDialogOpen;
    onRecoveredRef.current = onRecovered;
    onUnconfirmedRef.current = onUnconfirmed;
    onNothingToRemindRef.current = onNothingToRemind;
  });

  useEffect(() => {
    const controller = new AbortController();
    let isChecking = false;

    const run = (attempts: number): void => {
      if (isChecking) {
        return;
      }
      isChecking = true;
      runTopupRecoveryCheck({
        attempts,
        signal: controller.signal,
        isDialogOpen: () => isDialogOpenRef.current,
        checkStatus: (intentId, signal) =>
          checkStatusWithDeadline(intentId, source, signal),
        wait: waitForPoll,
        now: () => new Date(),
        onRecovered: (recovered) => onRecoveredRef.current(recovered),
        onUnconfirmed: (unconfirmed) => onUnconfirmedRef.current?.(unconfirmed),
        onNothingToRemind: () => onNothingToRemindRef.current?.(),
      })
        .catch(logRecoveryFailure)
        .finally(() => {
          isChecking = false;
        });
    };

    const handleVisibility = (): void => {
      if (document.visibilityState === "visible") {
        run(1);
      }
    };

    runCheckRef.current = run;
    run(MOUNT_CHECK_ATTEMPTS);
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      runCheckRef.current = null;
      controller.abort();
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [source]);

  useEffect(() => {
    if (!isReminding) {
      return;
    }
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") {
        runCheckRef.current?.(1);
      }
    }, REMINDER_CHECK_INTERVAL_MS);

    return () => clearInterval(timer);
  }, [isReminding]);

  // A dialog that sat on "processing" without the widget's success is closed
  // by the user: ask once more, the payment may have been credited meanwhile.
  useEffect(() => {
    const wasOpen = wasDialogOpenRef.current;
    wasDialogOpenRef.current = isDialogOpen;
    if (wasOpen && !isDialogOpen) {
      runCheckRef.current?.(1);
    }
  }, [isDialogOpen]);
};
