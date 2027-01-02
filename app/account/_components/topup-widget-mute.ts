/**
 * When the account stops reminding about a top-up, by what the widget said.
 * The reminder is for a page that never heard the outcome.
 * - A reported payment mutes for good: nothing may invite to pay again.
 * - A decline mutes nothing: the widget stays open for another method.
 * - A closed widget mutes, unless the page is left right away: SBP, T-Pay and
 *   SberPay may close the widget before the bank app takes over.
 */
import { WIDGET_CANCELLED_REASON } from "@/client/shared/analytics/track-payment";
import {
  liftProvisionalMuteOf,
  muteStoredTopupOf,
  muteStoredTopupProvisionallyOf,
} from "./top-up-recovery";

/** How soon after a closed widget a hidden page means a bank app. */
export const PROVISIONAL_MUTE_WINDOW_MS = 10_000;

const watchForLeaving = (onLeave: () => void): void => {
  const stop = (): void => {
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", handleVisibility);
    window.removeEventListener("pagehide", leave);
  };
  const leave = (): void => {
    stop();
    onLeave();
  };
  const handleVisibility = (): void => {
    if (document.visibilityState === "hidden") {
      leave();
    }
  };
  const timer = setTimeout(stop, PROVISIONAL_MUTE_WINDOW_MS);
  document.addEventListener("visibilitychange", handleVisibility);
  window.addEventListener("pagehide", leave);
};

export type TopupWidgetMute = {
  onSuccess: () => void;
  onFail: (reason: string) => void;
  onComplete: (isSuccess: boolean) => void;
};

/** One widget's rule; its callbacks are reported as they come. */
export const createTopupWidgetMute = (intentId: string): TopupWidgetMute => {
  let hasDeclined = false;
  let hasLeft = false;

  const lift = (): void => {
    hasLeft = true;
    liftProvisionalMuteOf(intentId);
  };
  const muteProvisionally = (): void => {
    // A widget the page was left from is not muted again on the way back.
    if (hasLeft) {
      return;
    }
    if (document.visibilityState === "hidden") {
      lift();
      return;
    }
    muteStoredTopupProvisionallyOf(intentId);
    watchForLeaving(lift);
  };

  return {
    onSuccess: () => muteStoredTopupOf(intentId),
    onFail: (reason) => {
      if (reason === WIDGET_CANCELLED_REASON) {
        muteProvisionally();
        return;
      }
      hasDeclined = true;
    },
    onComplete: (isSuccess) => {
      if (isSuccess) {
        muteStoredTopupOf(intentId);
        return;
      }
      if (!hasDeclined) {
        muteProvisionally();
      }
    },
  };
};
