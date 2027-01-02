/**
 * When the account stops reminding about a top-up, by what the widget said.
 * The reminder is for a page that never heard the outcome.
 * - A reported payment mutes for good: nothing may invite to pay again.
 * - A decline or a closed widget mutes, unless the page is left: the person may
 *   choose SBP, T-Pay or SberPay after a decline, and these may close the widget
 *   before the bank app takes over. After a decline the widget stays open, so
 *   the page is watched until a close; after a close, only for a moment.
 */
import { WIDGET_CANCELLED_REASON } from "@/client/shared/analytics/track-payment";
import {
  liftProvisionalMuteOf,
  muteStoredTopupOf,
  muteStoredTopupProvisionallyOf,
} from "./top-up-recovery";

/** How soon after a closed widget a hidden page means a bank app. */
export const PROVISIONAL_MUTE_WINDOW_MS = 10_000;

/** Calls `onLeave` once the page is hidden or left; returns how to stop. */
const watchForLeaving = (
  onLeave: () => void,
  windowMs: number | null
): (() => void) => {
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
  const timer = windowMs === null ? undefined : setTimeout(stop, windowMs);
  document.addEventListener("visibilitychange", handleVisibility);
  window.addEventListener("pagehide", leave);

  return stop;
};

export type TopupWidgetMute = {
  onSuccess: () => void;
  onFail: (reason: string) => void;
  onComplete: (isSuccess: boolean) => void;
};

/** One widget's rule; its callbacks are reported as they come. */
export const createTopupWidgetMute = (intentId: string): TopupWidgetMute => {
  let hasLeft = false;
  let stopWatching: (() => void) | null = null;

  const lift = (): void => {
    hasLeft = true;
    liftProvisionalMuteOf(intentId);
  };
  /** `windowMs` null: watch until the widget says more. */
  const muteProvisionally = (windowMs: number | null): void => {
    // A widget the page was left from is not muted again on the way back.
    if (hasLeft) {
      return;
    }
    if (document.visibilityState === "hidden") {
      lift();
      return;
    }
    muteStoredTopupProvisionallyOf(intentId);
    stopWatching?.();
    stopWatching = watchForLeaving(lift, windowMs);
  };
  const muteForGood = (): void => {
    stopWatching?.();
    muteStoredTopupOf(intentId);
  };

  return {
    onSuccess: muteForGood,
    onFail: (reason) => {
      if (reason === WIDGET_CANCELLED_REASON) {
        muteProvisionally(PROVISIONAL_MUTE_WINDOW_MS);
        return;
      }
      // A decline is seen on the page: the person is back in the widget.
      hasLeft = false;
      muteProvisionally(null);
    },
    onComplete: (isSuccess) => {
      if (isSuccess) {
        muteForGood();
        return;
      }
      muteProvisionally(PROVISIONAL_MUTE_WINDOW_MS);
    },
  };
};
