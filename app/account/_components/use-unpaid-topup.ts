"use client";

import {
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { checkStatusWithDeadline } from "./check-status-with-deadline";
import type {
  RecoveredTopup,
  UnconfirmedTopup,
} from "./run-topup-recovery-check";
import type { PollResult } from "./top-up-poll-outcome";
import { claimStoredTopup, isTopupToRemind } from "./top-up-recovery";

export type TopupRetryOutcome =
  /** Credited already: show that instead of a way to pay. */
  | { kind: "paid"; recovered: RecoveredTopup }
  | { kind: "pay" }
  /** Nothing to remind about any more: no invitation to pay. */
  | { kind: "withdrawn" };

/** What «Повторить» leads to: the payment is asked about once first. */
export const resolveTopupRetry = async ({
  unpaid,
  checkStatus,
  now,
}: {
  unpaid: UnconfirmedTopup;
  checkStatus: (intentId: string) => Promise<PollResult>;
  now: () => Date;
}): Promise<TopupRetryOutcome> => {
  const result = await checkStatus(unpaid.intentId);
  if (result.kind === "succeeded") {
    // The entry is kept until the success is shown.
    return {
      kind: "paid",
      recovered: {
        amountMajor: unpaid.amountMajor,
        balanceTotalMinor: result.balanceTotalMinor,
      },
    };
  }

  return isTopupToRemind(unpaid.intentId, now())
    ? { kind: "pay" }
    : { kind: "withdrawn" };
};

type UnpaidTopupOptions = {
  /** «Пополнить»: takes the focus when a focused card goes. */
  buttonRef: RefObject<HTMLButtonElement | null>;
  /** What the card stands in. */
  regionRef: RefObject<HTMLElement | null>;
  isDialogOpenRef: RefObject<boolean>;
  onPaid: (recovered: RecoveredTopup) => void;
  onPay: (amountMajor: number) => void;
};

/** The state of the card of an unconfirmed top-up. */
export const useUnpaidTopup = ({
  buttonRef,
  regionRef,
  isDialogOpenRef,
  onPaid,
  onPay,
}: UnpaidTopupOptions) => {
  const [unpaidTopup, setUnpaidTopup] = useState<UnconfirmedTopup | null>(null);
  const [isChecking, setIsChecking] = useState(false);
  const isCheckingRef = useRef(false);
  /** Grows when the card is taken away: a retry still waiting is then stale. */
  const removalRef = useRef(0);

  const remove = useCallback((): void => {
    removalRef.current += 1;
    setUnpaidTopup(null);
  }, []);

  /** Takes the card away on its own, not by a press. */
  const withdraw = useCallback((): void => {
    if (regionRef.current?.contains(document.activeElement)) {
      buttonRef.current?.focus();
    }
    remove();
  }, [buttonRef, regionRef, remove]);

  // Another tab heard the outcome, hid the card or started a new payment.
  const intentId = unpaidTopup?.intentId ?? null;
  useEffect(() => {
    if (intentId === null) {
      return;
    }
    const handleStorage = (): void => {
      if (!isTopupToRemind(intentId, new Date())) {
        withdraw();
      }
    };
    window.addEventListener("storage", handleStorage);

    return () => window.removeEventListener("storage", handleStorage);
  }, [intentId, withdraw]);

  const retry = async (unpaid: UnconfirmedTopup): Promise<void> => {
    if (isCheckingRef.current) {
      return;
    }
    isCheckingRef.current = true;
    setIsChecking(true);
    const removal = removalRef.current;
    const outcome = await resolveTopupRetry({
      unpaid,
      checkStatus: (id) => checkStatusWithDeadline(id, "account"),
      now: () => new Date(),
    });
    isCheckingRef.current = false;
    setIsChecking(false);

    if (isDialogOpenRef.current) {
      return;
    }
    if (outcome.kind === "paid") {
      // Shown or replaced elsewhere meanwhile.
      if (!claimStoredTopup(unpaid.intentId)) {
        withdraw();
        return;
      }
      remove();
      onPaid(outcome.recovered);
      return;
    }
    // Hidden or replaced while asking: the press no longer stands.
    if (removal !== removalRef.current) {
      return;
    }
    if (outcome.kind === "withdrawn") {
      withdraw();
      return;
    }
    remove();
    onPay(unpaid.amountMajor);
  };

  return {
    unpaidTopup,
    isChecking,
    show: setUnpaidTopup,
    remove,
    withdraw,
    retry,
  };
};
