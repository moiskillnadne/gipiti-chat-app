import { useEffect, useRef, useState } from "react";
import { requestDiscount } from "@/app/account/subscription/_lib/accept-discount-request";
import {
  requestCancel,
  sendCancellationFeedback,
} from "@/app/account/subscription/_lib/cancel-requests";
import type { DiscountDto } from "@/app/account/subscription/_lib/discount-texts";
import { track } from "@/client/shared/analytics/analytics";
import type { SubscriptionDto } from "@/client/shared/api/types";
import type { CancelOutcome } from "@/server/modules/subscription/cancel-subscription";
import { useRefreshAfterSuccess } from "./use-refresh-after-success";

/** When the window says that the payment service is slow. */
const SLOW_AFTER_MS = 8000;

export type RetentionStage =
  | {
      name: "choice";
      busy: "accept" | "cancel" | null;
      hasCancelError: boolean;
    }
  | { name: "accepted"; discount: DiscountDto | null }
  | { name: "refused"; subscription: SubscriptionDto | null }
  | { name: "no_answer"; isRetrying: boolean }
  | { name: "survey"; isSubmitting: boolean }
  | { name: "done" };

const CHOICE: RetentionStage = {
  name: "choice",
  busy: null,
  hasCancelError: false,
};

/** The stages of the window with the offer: take the discount, or cancel. */
export const useRetentionFlow = () => {
  const { markSucceeded, refreshIfPending } = useRefreshAfterSuccess();
  const [stage, setStage] = useState<RetentionStage>(CHOICE);
  const [outcome, setOutcome] = useState<CancelOutcome | null>(null);
  const [isSlow, setIsSlow] = useState(false);
  // The buttons stay pressable while they wait, so a second press ends here.
  const isInFlightRef = useRef(false);

  const runAlone = async (request: () => Promise<void>): Promise<void> => {
    if (isInFlightRef.current) {
      return;
    }
    isInFlightRef.current = true;
    try {
      await request();
    } finally {
      isInFlightRef.current = false;
    }
  };

  const isAccepting =
    (stage.name === "choice" && stage.busy === "accept") ||
    (stage.name === "no_answer" && stage.isRetrying);
  /** A request is on its way: the window cannot be left. */
  const isLocked =
    isAccepting || (stage.name === "choice" && stage.busy === "cancel");

  useEffect(() => {
    if (!isAccepting) {
      setIsSlow(false);
      return;
    }
    const timer = setTimeout(() => setIsSlow(true), SLOW_AFTER_MS);

    return () => clearTimeout(timer);
  }, [isAccepting]);

  const accept = async (): Promise<void> => {
    const wasUnanswered = stage.name === "no_answer";
    setStage(
      wasUnanswered
        ? { name: "no_answer", isRetrying: true }
        : { ...CHOICE, busy: "accept" }
    );
    const result = await requestDiscount(wasUnanswered);
    // Whatever came back, the page behind may be out of date.
    markSucceeded();

    if (result.kind === "accepted") {
      // After a lost answer, `already_accepted` is this window's own accept.
      if (result.isNew || wasUnanswered) {
        track("retention_offer_accepted", {});
      }
      setStage({ name: "accepted", discount: result.discount });
      return;
    }
    setStage(
      result.kind === "refused"
        ? { name: "refused", subscription: result.subscription }
        : { name: "no_answer", isRetrying: false }
    );
  };

  const cancel = async (): Promise<void> => {
    setStage({ ...CHOICE, busy: "cancel" });
    try {
      const cancelOutcome = await requestCancel();
      markSucceeded();
      track("subscription_cancelled", { hadOffer: true });
      setOutcome(cancelOutcome);
      setStage({ name: "survey", isSubmitting: false });
    } catch {
      setStage({ ...CHOICE, hasCancelError: true });
    }
  };

  const submitSurvey = async (
    reason: string | null,
    otherText: string
  ): Promise<void> => {
    setStage({ name: "survey", isSubmitting: true });
    await sendCancellationFeedback(reason, otherText);
    setStage({ name: "done" });
  };

  return {
    stage,
    outcome,
    isSlow,
    isLocked,
    accept: () => runAlone(accept),
    cancel: () => runAlone(cancel),
    submitSurvey: (reason: string | null, otherText: string) =>
      runAlone(() => submitSurvey(reason, otherText)),
    refreshIfPending,
  };
};
