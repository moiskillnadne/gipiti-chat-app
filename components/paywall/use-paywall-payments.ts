"use client";

import { useEffect, useRef, useState } from "react";
import { usePayment } from "@/app/(auth)/manage-subscription/hooks/use-payment";
import {
  clearStoredPaymentOf,
  getStoredPaymentIntent,
} from "@/app/(auth)/manage-subscription/utils/payment-utils";
import type { RecoveredTopup } from "@/app/account/_components/run-topup-recovery-check";
import { clearStoredTopupOf } from "@/app/account/_components/top-up-recovery";
import { useTopupFlow } from "@/app/account/_components/use-topup-flow";
import { useTopupRecovery } from "@/app/account/_components/use-topup-recovery";
import { trackPaymentSucceeded } from "@/client/shared/analytics/track-payment";
import { fetchPaymentIntentStatus } from "@/client/shared/api/payment-intent";
import type {
  PaymentIntentStatusDto,
  PaywallDto,
} from "@/client/shared/api/types";
import {
  RUB_MINOR_UNITS,
  TOPUP_MIN_MAJOR_UNITS,
} from "@/lib/billing/constants";
import { majorToMinorUnits, minorToMajorUnits } from "@/lib/billing/money";
import { clientLog } from "@/lib/client-logger";
import {
  clearPaymentMarker,
  PAYMENT_MARKER_LIFETIME_MS,
  type PaywallPaymentKind,
  readPaymentMarker,
  writePaymentMarker,
} from "./paywall-payment-marker";
import {
  derivePaywallView,
  type PaywallLevel,
  type PaywallSuccess,
  type PaywallView,
  type StoredUnconfirmed,
} from "./paywall-view";

const DEFAULT_TOPUP_MAJOR = 500;

/**
 * A widget the user only closed is no declined payment: the window goes back
 * to its level. Both payment flows take the option from here.
 */
const FLOW_OPTIONS = {
  source: "paywall",
  isCancelDeclined: false,
} as const;

/** Screens a payment recovered by itself may replace while the window is shut. */
const RESTING_VIEWS: ReadonlySet<PaywallView["name"]> = new Set([
  "offer",
  "topup",
  "unconfirmed",
]);
const RECOVERED_VIEWS: ReadonlySet<PaywallView["name"]> = new Set([
  "processing",
  "declined",
  "success",
]);

const toSubscriptionSuccess = (
  status: PaymentIntentStatusDto
): PaywallSuccess => ({
  kind: "subscription",
  amountMinor: status.amount.amountMinor,
  balanceMinor: status.balance?.total.amountMinor ?? null,
  nextChargeAt:
    status.subscription?.nextPayment?.date ??
    status.subscription?.currentPeriodEnd ??
    null,
});

const readStoredUnconfirmed = (userId: string): StoredUnconfirmed | null => {
  const marker = readPaymentMarker(userId);

  return marker?.unconfirmedIntentId
    ? {
        intentId: marker.unconfirmedIntentId,
        kind: marker.kind,
        isChecking: false,
        hasRechecked: false,
      }
    : null;
};

const markPayment = (userId: string, kind: PaywallPaymentKind): void => {
  writePaymentMarker(userId, {
    kind,
    expiresAt: Date.now() + PAYMENT_MARKER_LIFETIME_MS,
  });
};

/**
 * Both payments of the window, and what it shows of them. Mounted only for an
 * account that looks at the window or has a payment to finish in it.
 */
export const usePaywallPayments = ({
  userId,
  paywall,
  priceMinor,
  isOpen,
  onPaid,
  onRecovered,
}: {
  userId: string;
  paywall: PaywallDto | undefined;
  priceMinor: number | null;
  isOpen: boolean;
  /** The balance and who may see the window have changed. */
  onPaid: () => void;
  /** A payment of before shows up while the window is shut. */
  onRecovered: () => void;
}) => {
  const [level, setLevel] = useState<PaywallLevel>("offer");
  const [success, setSuccess] = useState<PaywallSuccess | null>(null);
  const [stored, setStored] = useState(() => readStoredUnconfirmed(userId));
  const [recoveredTopup, setRecoveredTopup] = useState<RecoveredTopup | null>(
    null
  );

  const payment = usePayment({
    ...FLOW_OPTIONS,
    hasToasts: false,
    onSucceeded: (status) => {
      setSuccess(toSubscriptionSuccess(status));
      clearPaymentMarker(userId);
      onPaid();
    },
  });

  const topupMin = paywall?.topup?.min.amountMinor;
  const minAmountMajor =
    topupMin === undefined
      ? TOPUP_MIN_MAJOR_UNITS
      : minorToMajorUnits(topupMin, RUB_MINOR_UNITS);
  const flow = useTopupFlow({
    ...FLOW_OPTIONS,
    isOpen,
    minAmountMajor,
    minorUnits: RUB_MINOR_UNITS,
    defaultAmountMajor: DEFAULT_TOPUP_MAJOR,
    hasAlternativePaymentMethods:
      paywall?.hasAlternativePaymentMethods ?? false,
    hasFirstPaymentBonus: paywall?.hasFirstPaymentBonus ?? false,
    recoveredTopup,
    // The balance alone: a success re-reads the rest below.
    onBalanceChanged: onPaid,
  });

  useTopupRecovery({
    source: "paywall",
    isDialogOpen: isOpen,
    onRecovered: (recovered) => {
      setRecoveredTopup(recovered);
      setStored(null);
      onPaid();
    },
  });

  const view = derivePaywallView({
    level,
    subscription: payment.state,
    success,
    topup: flow.stage,
    topupError: flow.submitError,
    priceMinor,
    topupToMinor: (amountMajor) =>
      majorToMinorUnits(amountMajor, RUB_MINOR_UNITS),
    stored,
  });

  const topupIntentId =
    flow.stage.name === "unconfirmed" ? flow.stage.intentId : null;
  const isSubscriptionUnconfirmed = payment.state.phase === "unconfirmed";

  // Kept, so that a reload does not bring a live pay button back.
  useEffect(() => {
    const intentId = isSubscriptionUnconfirmed
      ? getStoredPaymentIntent()?.intentId
      : topupIntentId;
    if (!intentId) {
      return;
    }
    writePaymentMarker(userId, {
      kind: isSubscriptionUnconfirmed ? "subscription" : "topup",
      expiresAt: Date.now() + PAYMENT_MARKER_LIFETIME_MS,
      unconfirmedIntentId: intentId,
    });
  }, [userId, isSubscriptionUnconfirmed, topupIntentId]);

  const isTopupPaid = flow.stage.name === "success";
  const onPaidRef = useRef(onPaid);
  onPaidRef.current = onPaid;
  useEffect(() => {
    if (isTopupPaid) {
      clearPaymentMarker(userId);
      onPaidRef.current();
    }
  }, [userId, isTopupPaid]);

  const previousViewRef = useRef(view.name);
  const onRecoveredRef = useRef(onRecovered);
  onRecoveredRef.current = onRecovered;
  useEffect(() => {
    const previous = previousViewRef.current;
    previousViewRef.current = view.name;
    if (
      !isOpen &&
      RESTING_VIEWS.has(previous) &&
      RECOVERED_VIEWS.has(view.name)
    ) {
      onRecoveredRef.current();
    }
  }, [view.name, isOpen]);

  const recheckStored = async (): Promise<void> => {
    if (!stored || stored.isChecking) {
      return;
    }
    setStored({ ...stored, isChecking: true });
    try {
      const status = await fetchPaymentIntentStatus(stored.intentId);
      if (status.status === "succeeded") {
        trackPaymentSucceeded(stored.kind, status, "paywall");
        setSuccess(
          stored.kind === "subscription"
            ? toSubscriptionSuccess(status)
            : {
                kind: "topup",
                amountMinor: status.amount.amountMinor,
                balanceMinor: status.balance?.total.amountMinor ?? null,
                nextChargeAt: null,
              }
        );
        setStored(null);
        clearPaymentMarker(userId);
        clearStoredPaymentOf(stored.intentId);
        clearStoredTopupOf(stored.intentId);
        onPaid();
        return;
      }
    } catch (error) {
      clientLog.info("[Paywall] Could not check the payment", {
        message: error instanceof Error ? error.name : "unknown",
      });
    }
    setStored({ ...stored, isChecking: false, hasRechecked: true });
  };

  const recheck = async (): Promise<void> => {
    if (payment.state.phase === "unconfirmed") {
      await payment.recheck();
    } else if (flow.stage.name === "unconfirmed") {
      await flow.recheck();
    } else {
      await recheckStored();
    }
  };

  const subscribe = (planCode: string): void => {
    markPayment(userId, "subscription");
    flow.reset();
    setSuccess(null);
    payment.subscribe(planCode);
  };

  const submitTopup = (): void => {
    markPayment(userId, "topup");
    payment.reset();
    setSuccess(null);
    flow.submit();
  };

  /** Drops whatever the flows show and goes back to the first level. */
  const startOver = (): void => {
    payment.reset();
    flow.reset();
    setSuccess(null);
    setRecoveredTopup(null);
    setLevel("offer");
  };

  /**
   * «Не ждать». True: the payment was reported, so the window stays on «not
   * confirmed yet». False: there was nothing to wait for.
   */
  const stopWaiting = (): boolean =>
    payment.state.phase === "idle"
      ? flow.stopWaiting() === "unconfirmed"
      : payment.stopWaiting();

  /**
   * What closing the window does to the payments. An unconfirmed one stays: it
   * is shown again, not a pay button.
   */
  const leave = (): void => {
    if (view.name === "unconfirmed") {
      return;
    }
    if (view.name === "processing" && stopWaiting()) {
      return;
    }
    if (view.name === "declined" || view.name === "success") {
      clearPaymentMarker(userId);
    }
    startOver();
  };

  const retryDeclined = (): void => {
    const isTopup = view.name === "declined" && view.kind === "topup";
    payment.reset();
    flow.retry();
    clearPaymentMarker(userId);
    setLevel(isTopup ? "topup" : "offer");
  };

  return {
    view,
    topupAmount: flow.amount,
    minAmountMajor,
    bonusQuoteMinor: flow.bonusQuoteMinor,
    bonusPromisedMinor: flow.bonusPromisedMinor,
    setLevel,
    subscribe,
    submitTopup,
    recheck,
    stopWaiting,
    leave,
    startOver,
    retryDeclined,
  };
};
