"use client";

import { useCallback, useEffect } from "react";
import { useLocalStorage } from "usehooks-ts";
import { track } from "@/client/shared/analytics/analytics";
import { trackOnce } from "@/client/shared/analytics/track-once";
import {
  usePaywallActions,
  usePaywallBanner,
} from "@/components/paywall/paywall-context";
import { isBalanceOver } from "@/components/paywall/paywall-rules";
import { useBillingBalance } from "@/hooks/use-billing-balance";

const NOTICE_THRESHOLD = 50;
const WARN_THRESHOLD = 75;

export type SpendThreshold = typeof NOTICE_THRESHOLD | typeof WARN_THRESHOLD;

// Per-browser memory of which thresholds the user has dismissed, scoped to the
// current balance "epoch". When a fresh credit lands the epoch changes and the
// dismissed set is cleared, re-arming both thresholds.
type DismissState = {
  epoch: string;
  dismissed: number[];
};

const INITIAL_DISMISS_STATE: DismissState = { epoch: "", dismissed: [] };

const DISMISS_STORAGE_KEY = "spend-banner-dismissed";

/** The banner of an account that may see the payment window. */
export type SpendBannerOffer = {
  /** "999 ₽" */
  price: string;
  /** "в месяц" */
  per: string;
  /** Nothing is left: the banner says so and cannot be closed. */
  isOver: boolean;
  open: () => void;
};

export type SpendBanner = {
  isVisible: boolean;
  threshold: SpendThreshold | null;
  percent: number;
  dismiss: () => void;
  /** Null for today's banner. */
  offer: SpendBannerOffer | null;
};

const resolveThreshold = (percent: number): SpendThreshold | null => {
  if (percent >= WARN_THRESHOLD) {
    return WARN_THRESHOLD;
  }
  if (percent >= NOTICE_THRESHOLD) {
    return NOTICE_THRESHOLD;
  }
  return null;
};

/**
 * Drives the spend banner above the composer: reads the user's spend progress
 * (% of balance burned since the last credit) and tracks per-threshold dismissal
 * in localStorage. Each of the 50% / 75% thresholds shows once until dismissed,
 * and both re-arm automatically after a top-up/renewal (new epoch).
 */
export const useSpendBanner = (): SpendBanner => {
  // `chat.tsx` revalidates this key after a turn finishes.
  const { data } = useBillingBalance({
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
    shouldRetryOnError: false,
  });

  const [dismissState, setDismissState] = useLocalStorage<DismissState>(
    DISMISS_STORAGE_KEY,
    INITIAL_DISMISS_STATE
  );

  const percent = data?.spend?.spentPercent ?? 0;
  const epochKey = data?.spend?.epochKey ?? null;

  // A fresh credit (top-up / renewal / bonus) starts a new epoch — reset the
  // dismissed set so the banner can surface again.
  useEffect(() => {
    if (epochKey && epochKey !== dismissState.epoch) {
      setDismissState({ epoch: epochKey, dismissed: [] });
    }
  }, [epochKey, dismissState.epoch, setDismissState]);

  const threshold = resolveThreshold(percent);
  const isDismissed =
    threshold !== null &&
    epochKey === dismissState.epoch &&
    dismissState.dismissed.includes(threshold);
  const paywall = usePaywallBanner();
  const actions = usePaywallActions();
  const total = data?.balance?.total.amountMinor;
  const isOver =
    paywall !== null && total !== undefined && isBalanceOver(total);
  const isVisible =
    !paywall?.isHidden && (isOver || (threshold !== null && !isDismissed));

  // The window leaves a banner already on screen where it is.
  useEffect(() => {
    actions?.reportBanner(isVisible);

    return () => actions?.reportBanner(false);
  }, [actions, isVisible]);

  // Once per tab session for an epoch and threshold, not on every chat page
  // that mounts the composer.
  useEffect(() => {
    if (!isVisible || threshold === null || !epochKey) {
      return;
    }
    trackOnce(`spend_banner:${epochKey}:${threshold}`, () =>
      track("paywall_shown", { surface: "spend_banner", threshold })
    );
  }, [isVisible, threshold, epochKey]);

  const dismiss = useCallback(() => {
    if (threshold === null || !epochKey) {
      return;
    }
    setDismissState((previous) => {
      const base =
        previous.epoch === epochKey
          ? previous
          : { epoch: epochKey, dismissed: [] };
      if (base.dismissed.includes(threshold)) {
        return base;
      }
      return { epoch: epochKey, dismissed: [...base.dismissed, threshold] };
    });
  }, [threshold, epochKey, setDismissState]);

  const offer: SpendBannerOffer | null =
    paywall && actions
      ? {
          price: paywall.price,
          per: paywall.per,
          isOver,
          open: actions.openFromBanner,
        }
      : null;

  return { isVisible, threshold, percent, dismiss, offer };
};
